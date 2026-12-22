<?php

namespace App\Controller;

use App\Entity\Drawing;
use App\Repository\DrawingRepository;
use App\Service\DrawingTools;
use App\Service\Scene;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/** API of the board page. The key in the path is the only access check. */
#[Route('/api/b')]
class BoardController
{
    private const KEY = '[\w-]{43}';
    private const MAX_SCENE_BYTES = 8_000_000;
    private const MAX_FILES_BYTES = 25_000_000;

    public function __construct(
        private readonly DrawingRepository $drawings,
        private readonly EntityManagerInterface $em,
    ) {}

    #[Route('', name: 'board_create', methods: ['POST'])]
    public function create(Request $request, DrawingTools $tools): JsonResponse
    {
        $tool = match ($request->query->get('kind')) {
            Drawing::KIND_DRAWING => 'create_board',
            Drawing::KIND_CHART => 'create_chart_board',
            default => 'create_sticker_board',
        };
        try {
            $board = $tools->call($tool, ['title' => 'Untitled'], $request->getSchemeAndHttpHost(), $request->getClientIp() ?? '');
        } catch (\InvalidArgumentException $e) {
            return $this->json(['error' => $e->getMessage()], 429);
        }

        return $this->json(['url' => $board['url']], 201);
    }

    /** Polled about once a second: answers 204 while the board is still at revision `rev`. */
    #[Route('/{key}', name: 'board_read', requirements: ['key' => self::KEY], methods: ['GET'])]
    public function read(string $key, Request $request): Response
    {
        $revision = $this->drawings->findRevision($key);
        if ($revision === null) {
            return $this->notFound();
        }
        if ($request->query->get('rev') === (string) $revision) {
            return new Response('', 204, ['Cache-Control' => 'no-store']);
        }
        $drawing = $this->drawings->findByKey($key);
        if (!$drawing) {
            return $this->notFound();
        }

        return $this->json($this->status($drawing) + ['elements' => $drawing->getElements()]);
    }

    /** Images are loaded separately, so that polling does not carry megabytes. */
    #[Route('/{key}/files', name: 'board_files', requirements: ['key' => self::KEY], methods: ['GET'])]
    public function files(string $key): JsonResponse
    {
        $drawing = $this->drawings->findByKey($key);

        return $drawing ? $this->json((object) $drawing->getFiles()) : $this->notFound();
    }

    /** Body: {elements?: changed elements only, files?: new images, title?: string} */
    #[Route('/{key}', name: 'board_save', requirements: ['key' => self::KEY], methods: ['POST'])]
    public function save(string $key, Request $request): JsonResponse
    {
        $data = json_decode($request->getContent(), true);
        $elements = $data['elements'] ?? [];
        $files = $data['files'] ?? [];
        $title = $data['title'] ?? null;
        if (!is_array($data) || !is_array($elements) || !is_array($files) || ($title !== null && !is_string($title))) {
            return $this->json(['error' => 'Invalid request'], 400);
        }

        try {
            $result = $this->drawings->change($key, function (Drawing $drawing) use ($elements, $files, $title) {
                $before = $drawing->getRevision();
                $scene = new Scene($drawing->getElements(), $before + 1);
                $scene->mergeFromBrowser($elements, $drawing->getKind());
                $changed = $scene->isChanged();
                if ($changed) {
                    $list = $scene->toArray();
                    if (strlen(json_encode($list, JSON_THROW_ON_ERROR)) > self::MAX_SCENE_BYTES) {
                        throw new \InvalidArgumentException('The board is too large');
                    }
                    $drawing->setElements($list);
                }
                if ($files) {
                    $drawing->setFiles($this->mergeFiles($drawing, $files));
                    $changed = true;
                }
                if ($title !== null && $title !== $drawing->getTitle()) {
                    $drawing->setTitle($title);
                    $changed = true;
                }
                if ($changed) {
                    $drawing->markEdited();
                }

                // If previousRevision is not the one the page knows, it has to load the board again
                return ['previousRevision' => $before] + $this->status($drawing);
            });
        } catch (\InvalidArgumentException $e) {
            return $this->json(['error' => $e->getMessage()], 422);
        }

        return $result === null ? $this->notFound() : $this->json($result);
    }

    #[Route('/{key}/view-link', name: 'board_view_link', requirements: ['key' => self::KEY], methods: ['POST'])]
    public function viewLink(string $key, Request $request): JsonResponse
    {
        $viewKey = $this->drawings->change($key, static fn(Drawing $drawing) => $drawing->ensureViewKey());

        return $viewKey === null ? $this->notFound() : $this->json(['url' => $request->getSchemeAndHttpHost() . '/v/' . $viewKey]);
    }

    #[Route('/{key}/keep', name: 'board_keep', requirements: ['key' => self::KEY], methods: ['POST'])]
    public function keep(string $key): JsonResponse
    {
        $result = $this->drawings->change($key, function (Drawing $drawing) {
            $drawing->keep();

            return $this->status($drawing);
        });

        return $result === null ? $this->notFound() : $this->json($result);
    }

    #[Route('/{key}', name: 'board_delete', requirements: ['key' => self::KEY], methods: ['DELETE'])]
    public function delete(string $key): JsonResponse
    {
        $drawing = $this->drawings->findByKey($key);
        if (!$drawing) {
            return $this->notFound();
        }
        $this->em->remove($drawing);
        $this->em->flush();

        return $this->json(['deleted' => true]);
    }

    private function status(Drawing $drawing): array
    {
        return [
            'kind' => $drawing->getKind(),
            'title' => $drawing->getTitle(),
            'revision' => $drawing->getRevision(),
            'expiresAt' => $drawing->getExpiresAt()->format('c'),
            'needsKeepAnswer' => $drawing->needsKeepAnswer(),
        ];
    }

    /** Adds new images and drops those no element refers to any more. */
    private function mergeFiles(Drawing $drawing, array $incoming): array
    {
        $files = $drawing->getFiles();
        foreach ($incoming as $id => $file) {
            $mime = $file['mimeType'] ?? null;
            $url = $file['dataURL'] ?? null;
            if (
                !preg_match('/^[\w-]{1,64}$/', (string) $id) || !is_string($mime) || !is_string($url)
                || !preg_match('~^image/[\w.+-]+$~', $mime) || !str_starts_with($url, 'data:image/')
            ) {
                throw new \InvalidArgumentException('Invalid image');
            }
            $files[$id] = ['id' => (string) $id, 'mimeType' => $mime, 'dataURL' => $url, 'created' => (int) ($file['created'] ?? 0)];
        }

        $used = array_flip(array_filter(array_column($drawing->getElements(), 'fileId'), is_string(...)));
        $files = array_intersect_key($files, $used);
        if (array_sum(array_map(static fn(array $f) => strlen($f['dataURL']), $files)) > self::MAX_FILES_BYTES) {
            throw new \InvalidArgumentException('Images on the board are too large');
        }

        return $files;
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
