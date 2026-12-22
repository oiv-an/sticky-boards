<?php

namespace App\Controller;

use Symfony\Component\ErrorHandler\Exception\FlattenException;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/** Symfony serves only APIs here, so every error is JSON. */
class ErrorController
{
    public function show(\Throwable $exception, Request $request): JsonResponse
    {
        $error = FlattenException::createFromThrowable($exception);
        $body = str_ends_with($request->getPathInfo(), '/mcp')
            ? ['jsonrpc' => '2.0', 'id' => null, 'error' => ['code' => -32603, 'message' => 'Internal error']]
            : ['error' => $error->getStatusText()];

        return new JsonResponse($body, $error->getStatusCode(), $error->getHeaders());
    }
}
