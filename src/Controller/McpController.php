<?php

namespace App\Controller;

use App\Service\DrawingTools;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/**
 * MCP endpoint (Streamable HTTP, plain JSON answers, no sessions, no login).
 *
 * Serves both protocol eras: requests with per-request `_meta` (2026-07-28)
 * and clients that open with `initialize` (2025-11-25 and earlier).
 */
class McpController
{
    private const MODERN = ['2026-07-28'];
    private const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
    private const META = 'io.modelcontextprotocol/';
    private const SERVER_INFO = ['name' => 'sticky-boards', 'title' => 'Sticky Boards', 'version' => '3.0.0'];

    private const INVALID_REQUEST = -32600;
    private const METHOD_NOT_FOUND = -32601;
    private const INVALID_PARAMS = -32602;
    private const PARSE_ERROR = -32700;
    private const HEADER_MISMATCH = -32020;
    private const UNSUPPORTED_VERSION = -32022;

    public function __construct(private readonly DrawingTools $tools) {}

    // Production nginx passes only /api/* to Symfony, hence the second path
    #[Route('/mcp', name: 'mcp')]
    #[Route('/api/mcp', name: 'mcp_api')]
    public function __invoke(Request $request): Response
    {
        if (!$request->isMethod('POST')) {
            return new Response('', 405, ['Allow' => 'POST']);
        }

        $message = json_decode($request->getContent(), true);
        if (json_last_error() !== JSON_ERROR_NONE) {
            return $this->error(null, self::PARSE_ERROR, 'Invalid JSON', 400);
        }
        if (!is_array($message) || array_is_list($message) || ($message['jsonrpc'] ?? null) !== '2.0') {
            return $this->error(null, self::INVALID_REQUEST, 'Send one JSON-RPC 2.0 message per POST', 400);
        }

        $id = $message['id'] ?? null;
        $method = $message['method'] ?? null;
        if (!is_string($method)) {
            // A response to a server request: this server never sends any, nothing to do
            return isset($message['result']) || isset($message['error'])
                ? new Response('', 202)
                : $this->error($id, self::INVALID_REQUEST, 'method is missing', 400);
        }
        if ($id === null) {
            return new Response('', 202);
        }
        if (!is_string($id) && !is_int($id)) {
            return $this->error(null, self::INVALID_REQUEST, 'id must be a string or an integer', 400);
        }
        $params = $message['params'] ?? [];
        if (!is_array($params)) {
            return $this->error($id, self::INVALID_PARAMS, 'params must be an object', 400);
        }

        $header = $request->headers->get('MCP-Protocol-Version');
        $meta = is_array($params['_meta'] ?? null) ? $params['_meta'] : [];
        $modern = isset($meta[self::META . 'protocolVersion']) || in_array($header, self::MODERN, true);
        if ($modern) {
            if ($failure = $this->checkModernRequest($request, $id, $method, $params, $meta)) {
                return $failure;
            }
        } elseif ($method !== 'initialize' && $header !== null && !in_array($header, self::LEGACY, true)) {
            return $this->unsupportedVersion($id, $header);
        }

        return match (true) {
            $modern && $method === 'server/discover' => $this->result($id, [
                'supportedVersions' => [...self::MODERN, ...self::LEGACY],
                'capabilities' => ['tools' => new \stdClass()],
                'instructions' => DrawingTools::INSTRUCTIONS,
                'ttlMs' => 3_600_000,
                'cacheScope' => 'public',
            ], true),
            !$modern && $method === 'initialize' => $this->initialize($id, $params),
            !$modern && $method === 'ping' => $this->result($id, new \stdClass(), false),
            $method === 'tools/list' => $this->result(
                $id,
                ['tools' => $this->tools->definitions()] + ($modern ? ['ttlMs' => 3_600_000, 'cacheScope' => 'public'] : []),
                $modern,
            ),
            $method === 'tools/call' => $this->callTool($request, $id, $params, $modern),
            default => $this->error($id, self::METHOD_NOT_FOUND, 'Method not found: ' . $method, $modern ? 404 : 200),
        };
    }

    /** Headers must repeat the values from the body. */
    private function checkModernRequest(Request $request, string|int $id, string $method, array $params, array $meta): ?JsonResponse
    {
        $version = $meta[self::META . 'protocolVersion'] ?? null;
        $expected = ['MCP-Protocol-Version' => $version, 'Mcp-Method' => $method];
        if ($method === 'tools/call') {
            $expected['Mcp-Name'] = $params['name'] ?? null;
        }
        foreach ($expected as $name => $value) {
            if ($value === null || $request->headers->get($name) !== $value) {
                return $this->error($id, self::HEADER_MISMATCH, sprintf('Header %s is missing or does not match the request body', $name), 400);
            }
        }
        if (!in_array($version, self::MODERN, true)) {
            return $this->unsupportedVersion($id, $version);
        }
        if (!is_array($meta[self::META . 'clientCapabilities'] ?? null)) {
            return $this->error($id, self::INVALID_PARAMS, 'params._meta must contain ' . self::META . 'clientCapabilities', 400);
        }

        return null;
    }

    private function initialize(string|int $id, array $params): JsonResponse
    {
        $requested = $params['protocolVersion'] ?? null;

        return $this->result($id, [
            'protocolVersion' => in_array($requested, self::LEGACY, true) ? $requested : self::LEGACY[0],
            'capabilities' => ['tools' => new \stdClass()],
            'serverInfo' => self::SERVER_INFO,
            'instructions' => DrawingTools::INSTRUCTIONS,
        ], false);
    }

    private function callTool(Request $request, string|int $id, array $params, bool $modern): JsonResponse
    {
        $name = $params['name'] ?? null;
        $args = $params['arguments'] ?? [];
        if (!is_string($name) || !is_array($args)) {
            return $this->error($id, self::INVALID_PARAMS, 'tools/call needs a tool name and an arguments object', $modern ? 400 : 200);
        }

        try {
            $data = $this->tools->call($name, $args, $request->getSchemeAndHttpHost(), $request->getClientIp() ?? '');
        } catch (\InvalidArgumentException $e) {
            // Tool errors go into the result, so that the model sees them and can correct itself
            return $this->result($id, [
                'content' => [['type' => 'text', 'text' => $e->getMessage()]],
                'isError' => true,
            ], $modern);
        }
        if ($data === null) {
            return $this->error($id, self::INVALID_PARAMS, 'Unknown tool: ' . $name, $modern ? 400 : 200);
        }

        return $this->result($id, [
            'content' => [['type' => 'text', 'text' => json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]],
            'structuredContent' => $data,
            'isError' => false,
        ], $modern);
    }

    private function result(string|int $id, array|object $result, bool $modern): JsonResponse
    {
        if ($modern) {
            $result = ['resultType' => 'complete'] + (array) $result + ['_meta' => [self::META . 'serverInfo' => self::SERVER_INFO]];
        }

        return $this->json(['jsonrpc' => '2.0', 'id' => $id, 'result' => $result]);
    }

    private function unsupportedVersion(string|int $id, mixed $requested): JsonResponse
    {
        return $this->error($id, self::UNSUPPORTED_VERSION, 'Unsupported protocol version', 400, [
            'supported' => [...self::MODERN, ...self::LEGACY],
            'requested' => $requested,
        ]);
    }

    private function error(string|int|null $id, int $code, string $message, int $status, ?array $data = null): JsonResponse
    {
        $error = ['code' => $code, 'message' => $message] + ($data ? ['data' => $data] : []);

        return $this->json(['jsonrpc' => '2.0', 'id' => $id, 'error' => $error], $status);
    }

    private function json(array $body, int $status = 200): JsonResponse
    {
        $response = new JsonResponse(null, $status, ['Cache-Control' => 'no-store']);
        $response->setEncodingOptions(JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $response->setData($body);

        return $response;
    }
}
