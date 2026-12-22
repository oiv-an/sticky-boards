<?php

namespace App\Controller;

use App\Repository\DrawingRepository;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/** Read-only API of the board page. Must never return the access key. */
#[Route('/api/v/{key}', requirements: ['key' => '[\w-]{43}'], methods: ['GET'])]
class ViewController
{
    public function __construct(private readonly DrawingRepository $drawings) {}

    /** Polled like BoardController::read(). */
    #[Route('', name: 'view_read')]
    public function read(string $key, Request $request): Response
    {
        $revision = $this->drawings->findRevision($key, true);
        if ($revision !== null && $request->query->get('rev') === (string) $revision) {
            return new Response('', 204, ['Cache-Control' => 'no-store']);
        }
        $drawing = $revision === null ? null : $this->drawings->findByViewKey($key);

        return $drawing ? $this->json([
            'kind' => $drawing->getKind(),
            'title' => $drawing->getTitle(),
            'revision' => $drawing->getRevision(),
            'elements' => $drawing->getElements(),
        ]) : $this->notFound();
    }

    #[Route('/files', name: 'view_files')]
    public function files(string $key): JsonResponse
    {
        $drawing = $this->drawings->findByViewKey($key);

        return $drawing ? $this->json((object) $drawing->getFiles()) : $this->notFound();
    }

    private function notFound(): JsonResponse
    {
        return $this->json(['error' => 'Board not found'], 404);
    }

    private function json(array|object $data, int $status = 200): JsonResponse
    {
        $response = new JsonResponse(null, $status, ['Cache-Control' => 'no-store', 'X-Robots-Tag' => 'noindex']);
        $response->setEncodingOptions(JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $response->setData($data);

        return $response;
    }
}
