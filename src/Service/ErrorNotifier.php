<?php

namespace App\Service;

use Psr\Cache\CacheItemPoolInterface;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\Request;

/**
 * Optional error reports to the owner's Telegram bot. Off while TG_ERROR_BOT_TOKEN or TG_ERROR_CHAT_ID is empty.
 * Every error = ONE sendDocument: short caption + .txt file with full details.
 * Env (git-ignored files only): TG_ERROR_BOT_TOKEN, TG_ERROR_CHAT_ID, TG_ERROR_THREAD_ID, APP_NAME.
 * Never throws: failures of the notifier itself are only logged.
 */
class ErrorNotifier
{
    private const DEDUP_TTL = 300; // same error at most once per 5 min
    private const TIMEOUT = 5;

    private bool $sending = false; // recursion guard

    public function __construct(
        private readonly CacheItemPoolInterface $cache,
        private readonly LoggerInterface $logger,
        #[Autowire('%kernel.project_dir%')]
        private readonly string $projectDir,
    ) {}

    public function notifyException(\Throwable $e, ?Request $request = null, array $context = [], string $level = 'error'): void
    {
        $this->report(
            get_class($e),
            $e->getMessage(),
            $e->getFile(),
            $e->getLine(),
            $request,
            $context,
            $level,
            $e->getTraceAsString(),
            $e->getPrevious(),
        );
    }

    /**
     * Frontend error from /api/client-error.
     */
    public function notifyClientError(array $data, Request $request): void
    {
        $this->report(
            'ClientError',
            (string) ($data['message'] ?? 'Unknown client error'),
            (string) ($data['source'] ?? $data['url'] ?? 'frontend'),
            (int) ($data['line'] ?? 0),
            $request,
            $data,
            'client',
            (string) ($data['stack'] ?? ''),
        );
    }

    private function report(
        string $class,
        string $message,
        string $file,
        int $line,
        ?Request $request,
        array $context,
        string $level,
        string $trace,
        ?\Throwable $previous = null,
    ): void {
        if ($this->sending) {
            return;
        }
        $this->sending = true;

        try {
            $hash = 'err_notify_' . sha1($class . '|' . $message . '|' . $file . '|' . $line);
            $item = $this->cache->getItem($hash);
            if ($item->isHit()) {
                return; // anti-spam
            }
            $item->set(1)->expiresAfter(self::DEDUP_TTL);
            $this->cache->save($item);

            $app = $this->appName();
            $relFile = $this->relPath($file);
            $shortClass = substr(strrchr('\\' . $class, '\\'), 1);

            // Caption: short, no full paths, no trace
            $where = basename($relFile) . ':' . $line;
            if ($request) {
                $where .= ' · ' . $request->getMethod() . ' ' . $request->getPathInfo();
            }
            $msg = mb_strlen($message) > 150 ? mb_substr($message, 0, 149) . '…' : $message;
            $caption = '🔴 ' . $app . "\n" . $shortClass . ': ' . $msg . "\n" . $where;
            $caption = $this->mask(mb_substr($caption, 0, 300));

            // File: full details
            $out = [];
            $out[] = 'Level:     ' . $level;
            $out[] = 'App:       ' . $app;
            $out[] = 'Env:       ' . ($_ENV['APP_ENV'] ?? 'unknown');
            $out[] = 'Time:      ' . date('Y-m-d H:i:s T');
            $out[] = 'Exception: ' . $class;
            $out[] = 'Message:   ' . $message;
            $out[] = 'File:      ' . $relFile . ':' . $line;
            if ($request) {
                $out[] = '';
                $out[] = '--- Request';
                $out[] = 'Method:    ' . $request->getMethod();
                $out[] = 'URL:       ' . $request->getUri();
                $out[] = 'IP:        ' . $request->getClientIp();
                $out[] = 'UA:        ' . $request->headers->get('User-Agent', '');
            } elseif (PHP_SAPI === 'cli') {
                $out[] = '';
                $out[] = '--- CLI';
                $out[] = 'argv:      ' . implode(' ', $_SERVER['argv'] ?? []);
            }
            if ($context) {
                $out[] = '';
                $out[] = '--- Context';
                $out[] = json_encode($context, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT | JSON_PARTIAL_OUTPUT_ON_ERROR);
            }
            $depth = 0;
            while ($previous && $depth++ < 5) {
                $out[] = '';
                $out[] = '--- Previous: ' . get_class($previous) . ': ' . $previous->getMessage();
                $out[] = $this->relPath($previous->getFile()) . ':' . $previous->getLine();
                $previous = $previous->getPrevious();
            }
            if ($trace !== '') {
                $out[] = '';
                $out[] = '--- Stack trace';
                $out[] = $trace;
            }
            $content = $this->mask(str_replace($this->projectDir . '/', '', implode("\n", $out)));

            $filename = 'error-' . $app . '-' . date('YmdHis') . '.txt';
            $this->sendDocument($filename, $content, $caption);
        } catch (\Throwable $inner) {
            $this->logger->error('ErrorNotifier failed', ['message' => $inner->getMessage()]);
        } finally {
            $this->sending = false;
        }
    }

    private function sendDocument(string $filename, string $content, string $caption): bool
    {
        $fields = [
            'chat_id' => (string) ($_ENV['TG_ERROR_CHAT_ID'] ?? ''),
            'document' => new \CURLStringFile($content, $filename, 'text/plain'),
            'caption' => $caption,
        ];
        $thread = (string) ($_ENV['TG_ERROR_THREAD_ID'] ?? '');
        if ($thread !== '') {
            $fields['message_thread_id'] = $thread;
        }

        return $this->request('sendDocument', $fields);
    }

    /**
     * POST to Bot API via curl. On 429 waits retry_after once (max 5 s), otherwise drops.
     */
    private function request(string $method, array $fields, bool $retried = false): bool
    {
        $token = $_ENV['TG_ERROR_BOT_TOKEN'] ?? '';
        if ($token === '' || $fields['chat_id'] === '') {
            return false;
        }

        $ch = curl_init('https://api.telegram.org/bot' . $token . '/' . $method);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $fields, // multipart
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => self::TIMEOUT,
            CURLOPT_CONNECTTIMEOUT => self::TIMEOUT,
        ]);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        unset($ch); // curl_close() is a no-op since PHP 8.0 and deprecated in 8.5

        if ($body === false) {
            $this->logger->error('ErrorNotifier: curl error', ['error' => $err]);
            return false;
        }

        if ($code === 429 && !$retried) {
            $retryAfter = (int) (json_decode($body, true)['parameters']['retry_after'] ?? 0);
            if ($retryAfter > 0 && $retryAfter <= self::TIMEOUT) {
                sleep($retryAfter);
                return $this->request($method, $fields, true);
            }
            return false;
        }

        if ($code !== 200) {
            // "message thread not found" => topic id is wrong; do not create a new topic automatically
            $this->logger->error('ErrorNotifier: Telegram error', ['code' => $code, 'body' => mb_substr($body, 0, 500)]);
            return false;
        }

        return true;
    }

    private function appName(): string
    {
        return (string) ($_ENV['APP_NAME'] ?? 'sticky-boards');
    }

    private function relPath(string $path): string
    {
        return str_starts_with($path, $this->projectDir . '/') ? substr($path, strlen($this->projectDir) + 1) : $path;
    }

    private function mask(string $s): string
    {
        return preg_replace('/\d{6,12}:[A-Za-z0-9_-]{30,}/', '***', $s);
    }
}
