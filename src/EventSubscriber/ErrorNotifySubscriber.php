<?php

namespace App\EventSubscriber;

use App\Service\ErrorNotifier;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Reports unhandled exceptions (5xx) to Telegram via ErrorNotifier.
 * 4xx HttpExceptions (404, 403...) are ignored.
 */
class ErrorNotifySubscriber implements EventSubscriberInterface
{
    public function __construct(private readonly ErrorNotifier $notifier) {}

    public static function getSubscribedEvents(): array
    {
        return [KernelEvents::EXCEPTION => ['onException', 0]];
    }

    public function onException(ExceptionEvent $event): void
    {
        $e = $event->getThrowable();
        if ($e instanceof HttpExceptionInterface && $e->getStatusCode() < 500) {
            return;
        }

        $this->notifier->notifyException($e, $event->getRequest());
    }
}
