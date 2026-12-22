<?php

namespace App\EventSubscriber;

use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\KernelEvents;
use Symfony\Component\HttpFoundation\Response;

class WordPressRequestFilterSubscriber implements EventSubscriberInterface
{
    public static function getSubscribedEvents(): array
    {
        return [
            KernelEvents::REQUEST => ['onKernelRequest', 512],
            KernelEvents::EXCEPTION => ['onKernelException', 512],
        ];
    }

    public function onKernelRequest(RequestEvent $event): void
    {
        $request = $event->getRequest();
        $requestUri = $request->getRequestUri();

        // Проверяем, является ли запрос к WordPress файлу
        $isWordPressFile = $this->isWordPressRequest($requestUri);

        if ($isWordPressFile) {
            // Если это WordPress файл, сразу возвращаем 404 без обработки в Symfony
            $response = new Response('Not Found', 404, ['Content-Type' => 'text/plain']);
            $event->setResponse($response);
        }
    }

    public function onKernelException(ExceptionEvent $event): void
    {
        $request = $event->getRequest();
        $requestUri = $request->getRequestUri();
        $exception = $event->getThrowable();

        // Если это 404 ошибка для WordPress файла, подавляем её
        if ($this->isWordPressRequest($requestUri) &&
            $exception instanceof \Symfony\Component\HttpKernel\Exception\NotFoundHttpException) {

            $response = new Response('Not Found', 404, ['Content-Type' => 'text/plain']);
            $event->setResponse($response);
        }
    }

    private function isWordPressRequest(string $requestUri): bool
    {
        // Проверяем различные пути WordPress
        $wordpressPaths = [
            'wp-includes',
            'wp-content',
            'wp-admin',
            'wp-config.php',
            'wlwmanifest.xml',
            'xmlrpc.php',
            'wp-login.php',
            'wp-register.php',
        ];

        foreach ($wordpressPaths as $path) {
            if (strpos($requestUri, $path) !== false) {
                return true;
            }
        }

        // Проверяем распространенные WordPress файлы в корне
        $wordpressFiles = [
            'wp-activate.php',
            'wp-blog-header.php',
            'wp-comments-post.php',
            'wp-config-sample.php',
            'wp-cron.php',
            'wp-links-opml.php',
            'wp-load.php',
            'wp-mail.php',
            'wp-settings.php',
            'wp-signup.php',
            'wp-trackback.php',
        ];

        foreach ($wordpressFiles as $file) {
            if (basename($requestUri) === $file) {
                return true;
            }
        }

        return false;
    }
}
