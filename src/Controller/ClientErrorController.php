<?php

namespace App\Controller;

use App\Service\ErrorNotifier;
use Psr\Cache\CacheItemPoolInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Frontend errors -> ErrorNotifier (optional Telegram bot). The bot token never reaches JS.
 * Limits: body <= 5 KB, ~10 requests per minute per IP.
 */
class ClientErrorController extends AbstractController
{
    private const MAX_BODY = 5120;
    private const RATE_LIMIT = 10;

    #[Route('/api/client-error', name: 'api_client_error', methods: ['POST'])]
    public function report(Request $request, ErrorNotifier $notifier, CacheItemPoolInterface $cache): JsonResponse
    {
        $body = $request->getContent();
        if (strlen($body) > self::MAX_BODY) {
            return $this->json(['ok' => false], 413);
        }

        // Fixed 1-minute window counter per IP
        $key = 'client_err_rl_' . sha1((string) $request->getClientIp()) . '_' . intdiv(time(), 60);
        $item = $cache->getItem($key);
        $count = (int) ($item->isHit() ? $item->get() : 0);
        if ($count >= self::RATE_LIMIT) {
            return $this->json(['ok' => false], 429);
        }
        $item->set($count + 1)->expiresAfter(70);
        $cache->save($item);

        $data = json_decode($body, true);
        if (!is_array($data) || empty($data['message'])) {
            return $this->json(['ok' => false], 400);
        }

        // Keep only known fields, as strings
        $clean = [];
        foreach (['message', 'source', 'line', 'column', 'stack', 'url', 'userAgent', 'type'] as $f) {
            if (isset($data[$f]) && is_scalar($data[$f])) {
                $clean[$f] = (string) $data[$f];
            }
        }

        $notifier->notifyClientError($clean, $request);

        return $this->json(['ok' => true]);
    }
}
