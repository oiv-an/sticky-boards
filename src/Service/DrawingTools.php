<?php

namespace App\Service;

use App\Entity\Drawing;
use App\Repository\DrawingRepository;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Cache\CacheItemPoolInterface;

/** MCP tools: definitions shown to the agent and their implementation. */
class DrawingTools
{
    public const INSTRUCTIONS = <<<'TXT'
        Shared online boards. You fill them with these tools, the user sees and edits the same board in a browser.

        Three kinds of boards:
        - Sticker board (create_sticker_board, add_stickers, update_stickers, arrange_stickers): thinking in colored sticky notes. The default choice for ideas, brainstorming, plans, tasks, notes, breaking a topic down.
        - Drawing board (create_board, add_elements, update_elements): shapes, arrows, freehand. Use it when the user asks for a free-form drawing or a scheme they will rearrange by hand.
        - Chart board (create_chart_board, add_charts, update_charts): a page of cards, each one an ECharts chart, a Mermaid diagram, a live Three.js scene or a p5.js sketch. Use it for data (numbers, statistics, dashboards, comparisons), for diagrams written as text (flowchart, sequence, gantt, ER, class, state, mindmap, timeline), and whenever the user wants something beautiful, animated, 3D or generative: a picture, a scene, an illustration, a visual explanation.
        get_board, get_view_link, delete_elements, rename_board and delete_board work with all of them.

        Charts: type "echarts" takes `option`, the usual ECharts option object as plain JSON (no functions, use string templates like "{b}: {c}" for formatters). Give every chart a `title` field instead of option.title, add `tooltip: {}` so that values show on hover, and prefer one clear chart per card over one overloaded chart. Type "mermaid" takes `code`, the diagram text. The user sees the result at once and can edit the JSON or the text in the browser; get_board returns their version.
        Live code: type "three" and type "p5" take `code`, JavaScript that runs in the viewer's browser inside an isolated frame of the card size. The network is blocked there: no fetch, no textures, models, fonts or scripts by URL, so build everything in code (geometry, procedural textures on a canvas, shaders, noise).
        - "three": `code` is the body of an async function with three variables: THREE (the three.js module), OrbitControls, and container (an empty div filling the card). Create the renderer yourself, size it from container.clientWidth / clientHeight, append renderer.domElement to container, animate with renderer.setAnimationLoop, and update the size on window "resize". Do not write import statements.
        - "p5": `code` is a normal global-mode sketch with setup() and draw(). Use createCanvas(windowWidth, windowHeight) and windowResized() so that it fills the card.
        For one big picture make a single card with width 1200 and height 700. Aim high on looks: lighting, shadows, fog, color palettes, smooth motion, many instanced objects are all cheap here. An error in the code is shown to the user under the card, and you do not see it, so write code you are sure of and keep each card self-contained.

        Stickers: one short thought per sticker (1-3 sentences), color = meaning (for example yellow idea, green decision, red risk, blue fact), and keep the meaning the same across the board.
        Tags connect stickers: a line is drawn between stickers that share a tag. A tag with # marks the main sticker of a topic: "#auth" is linked to every sticker tagged "auth". To link topics to a central sticker, tag the center "#project" and the main sticker of each topic "#auth", "project": the center is placed in the middle with the topics on both sides. The lines show the hierarchy: thick from the center to the topics, thin dashed from a topic to its stickers, dotted for any other shared tag. Usually give each topic one main sticker and 2-6 ordinary ones, and add a second shared tag only for a real cross-topic link: many shared tags turn the board into a web of lines.
        Do not pass x/y for stickers: they are placed by topic without overlaps. arrange_stickers moves everything, so call it only when the user asks to tidy the board. Text supports **bold**, _italic_ and "# heading".

        Workflow:
        1. create_sticker_board and create_board return `url` and `revision`. Always show the url to the user: it is the only way to open the board. No login exists; whoever has the url can view and edit, so treat it as a secret.
        2. Drawing boards: draw with add_elements. Send the whole diagram in one call: shapes first, arrows with `from`/`to` ids. Choose short readable ids yourself ("api", "db").
        3. When the user says they changed something, call get_board with `since_revision` set to the last revision you saw: it returns only what changed, with changed_by "user" or "agent". Without since_revision it returns the whole board.
        4. Change things with update_stickers / update_elements / delete_elements. Read the board first if the user may have edited it, and do not undo the user's edits unless asked.
        The user can paste a board url from another chat: pass it as `board`.

        Two links: `url` (/b/...) lets anyone edit and delete the board, so give it only to the user. When the user wants to show the board to other people, call get_view_link and give that link (/v/...): it opens the same live board read-only. A view link cannot be passed as `board`.

        Coordinates: pixels, x grows to the right, y grows down, x/y is the top-left corner. Negative values are fine. The browser fits everything on screen on open.
        Layout: boxes about 200x80, gaps of 80-120 between boxes so that arrows and their labels fit. Keep elements from overlapping. Later elements are drawn on top, so add backgrounds and frames first.
        Text inside a shape or on an arrow: set `text` on that element, never place a separate text element over it. Shapes grow in height to fit their text.
        Arrows with from/to stay attached: moving a shape moves its arrows.
        Pleasant backgrounds: #a5d8ff blue, #b2f2bb green, #ffec99 yellow, #ffc9c9 red, #d0bfff violet, #e9ecef gray.

        Storage: a board is deleted 7 days after the last edit; boards edited on different days are kept for a month, then the board page asks the user whether to keep them.
        TXT;

    private const BOARDS_PER_HOUR = 60;
    private const MAX_BATCH = 500;
    private const MAX_SCENE_BYTES = 8_000_000;

    public function __construct(
        private readonly DrawingRepository $drawings,
        private readonly EntityManagerInterface $em,
        private readonly CacheItemPoolInterface $cache,
    ) {}

    /** @return list<array<string, mixed>> */
    public function definitions(): array
    {
        $board = ['type' => 'string', 'description' => 'Board url or its key'];
        $new = $this->elementSchema(['type'], [
            'id' => ['type' => 'string', 'description' => 'Your own id: 1-60 characters A-Z a-z 0-9 _ -. Generated if omitted'],
            'type' => [
                'type' => 'string',
                'enum' => ['rectangle', 'ellipse', 'diamond', 'note', 'text', 'arrow', 'line', 'freedraw', 'frame'],
                'description' => 'note = sticky note 200x200; frame = titled area, `text` is its title; line and freedraw need `points`',
            ],
        ]);
        $patch = $this->elementSchema(['id'], ['id' => ['type' => 'string']]);

        $sticker = [
            'text' => ['type' => 'string'],
            'tags' => ['type' => 'array', 'items' => ['type' => 'string'], 'description' => 'Shared tags draw lines between stickers. "#topic" marks the main sticker of the topic, "topic" its ordinary ones'],
            'color' => ['type' => 'string', 'description' => implode(', ', array_keys(StickerEditor::COLORS)) . ' or a hex color. Default yellow'],
            'x' => ['type' => 'number', 'description' => 'Omit x and y for automatic placement'],
            'y' => ['type' => 'number'],
            'width' => ['type' => 'number', 'description' => 'Default 200'],
            'height' => ['type' => 'number', 'description' => 'Minimum height; by default follows the text'],
        ];
        $newSticker = ['type' => 'object', 'required' => ['text'], 'properties' => ['id' => ['type' => 'string', 'description' => 'Your own short id. Generated if omitted']] + $sticker];
        $stickerPatch = ['type' => 'object', 'required' => ['id'], 'properties' => ['id' => ['type' => 'string']] + $sticker];

        $chart = [
            'title' => ['type' => 'string', 'description' => 'Heading of the card'],
            'option' => ['type' => 'object', 'description' => 'echarts only: ECharts option as plain JSON, no functions'],
            'code' => ['type' => 'string', 'description' => 'mermaid: diagram text, for example "flowchart LR\n  a[Start] --> b[End]". three: body of an async function with THREE, OrbitControls and container. p5: global-mode sketch with setup() and draw()'],
            'width' => ['type' => 'number', 'description' => 'Card width in pixels, 240-2400. Default 640'],
            'height' => ['type' => 'number', 'description' => 'Chart height in pixels, 160-1600. Default 420'],
        ];
        $chartType = ['type' => 'string', 'enum' => ChartEditor::FORMATS];
        $newChart = ['type' => 'object', 'required' => ['type'], 'properties' => [
            'id' => ['type' => 'string', 'description' => 'Your own short id. Generated if omitted'],
            'type' => $chartType,
        ] + $chart];
        $chartPatch = ['type' => 'object', 'required' => ['id'], 'properties' => ['id' => ['type' => 'string']] + $chart];

        return [
            $this->tool('create_chart_board', 'Create chart board', 'Create a board of cards: charts (ECharts), text diagrams (Mermaid), live 3D scenes (Three.js) and generative sketches (p5.js). Returns the url to show to the user.', [
                'title' => ['type' => 'string'],
                'charts' => ['type' => 'array', 'items' => $newChart],
            ], ['title']),
            $this->tool('add_charts', 'Add charts', 'Add chart, diagram, Three.js or p5.js cards to a chart board, after the existing ones. All or nothing: on an error nothing is added.', [
                'board' => $board,
                'charts' => ['type' => 'array', 'items' => $newChart],
            ], ['board', 'charts']),
            $this->tool('update_charts', 'Change charts', 'Change title, option, code or size of chart cards. Send only the fields that change; option and code are replaced as a whole.', [
                'board' => $board,
                'charts' => ['type' => 'array', 'items' => $chartPatch],
            ], ['board', 'charts']),
            $this->tool('create_sticker_board', 'Create sticker board', 'Create a board of colored sticky notes for thinking: ideas, plans, brainstorming. Returns the url to show to the user.', [
                'title' => ['type' => 'string'],
                'stickers' => ['type' => 'array', 'items' => $newSticker],
            ], ['title']),
            $this->tool('add_stickers', 'Add stickers', 'Add stickers to a sticker board. All or nothing: on an error nothing is added.', [
                'board' => $board,
                'stickers' => ['type' => 'array', 'items' => $newSticker],
            ], ['board', 'stickers']),
            $this->tool('update_stickers', 'Change stickers', 'Change text, tags, color, position or size of stickers. Send only the fields that change; tags are replaced as a whole.', [
                'board' => $board,
                'stickers' => ['type' => 'array', 'items' => $stickerPatch],
            ], ['board', 'stickers']),
            $this->tool('arrange_stickers', 'Arrange stickers', 'Lay all stickers out again by topic. Overrides positions chosen by the user.', [
                'board' => $board,
            ], ['board']),
            $this->tool('create_board', 'Create drawing board', 'Create a new board for shapes, arrows and diagrams, optionally with a drawing on it. Returns the url to show to the user.', [
                'title' => ['type' => 'string'],
                'elements' => ['type' => 'array', 'items' => $new],
            ], ['title']),
            $this->tool('get_board', 'Read board', 'Read the board including everything the user drew or moved. Pass since_revision to get only the changes. Styles are listed only when they differ from the defaults: stroke_width 2, stroke_style and fill_style solid, opacity 100, font normal, text_color #1e1e1e, start_arrowhead none, end_arrowhead arrow.', [
                'board' => $board,
                'since_revision' => ['type' => 'integer', 'description' => 'Last revision you have seen'],
            ], ['board'], readOnly: true),
            $this->tool('add_elements', 'Draw', 'Add shapes, notes, texts, arrows, lines, freehand strokes or frames. All or nothing: on an error nothing is added.', [
                'board' => $board,
                'elements' => ['type' => 'array', 'items' => $new],
            ], ['board', 'elements']),
            $this->tool('update_elements', 'Change elements', 'Move, resize, restyle, retext or reconnect elements. Send only the fields that change.', [
                'board' => $board,
                'elements' => ['type' => 'array', 'items' => $patch],
            ], ['board', 'elements']),
            $this->tool('delete_elements', 'Delete elements', 'Delete elements, stickers or charts by id together with their labels. Arrows attached to a deleted shape stay and become detached.', [
                'board' => $board,
                'ids' => ['type' => 'array', 'items' => ['type' => 'string']],
            ], ['board', 'ids'], destructive: true),
            $this->tool('get_view_link', 'Get view-only link', 'Get a link that opens the board read-only, safe to send to other people. Always the same link for a board.', [
                'board' => $board,
            ], ['board']),
            $this->tool('rename_board', 'Rename board', 'Change the board title.', [
                'board' => $board,
                'title' => ['type' => 'string'],
            ], ['board', 'title']),
            $this->tool('delete_board', 'Delete board', 'Delete the whole board permanently. Only when the user explicitly asks for it.', [
                'board' => $board,
            ], ['board'], destructive: true),
        ];
    }

    /**
     * @return array<string, mixed>|null null if there is no such tool
     * @throws \InvalidArgumentException message for the agent
     */
    public function call(string $name, array $args, string $baseUrl, string $clientIp): ?array
    {
        return match ($name) {
            'create_board' => $this->create($args, $baseUrl, $clientIp),
            'create_sticker_board' => $this->create($args, $baseUrl, $clientIp, Drawing::KIND_STICKERS),
            'create_chart_board' => $this->create($args, $baseUrl, $clientIp, Drawing::KIND_CHART),
            'add_charts' => $this->editCharts($args, static fn(ChartEditor $editor, array $items) => $editor->add($items)),
            'update_charts' => $this->editCharts($args, static function (ChartEditor $editor, array $items) {
                foreach ($items as $item) {
                    if (!is_string($item['id'] ?? null)) {
                        throw new \InvalidArgumentException('Every chart needs an id');
                    }
                    $editor->update($item['id'], $item);
                }
            }),
            'add_stickers' => $this->editStickers($args, static fn(StickerEditor $editor, array $items) => $editor->add($items)),
            'update_stickers' => $this->editStickers($args, static function (StickerEditor $editor, array $items) {
                foreach ($items as $item) {
                    if (!is_string($item['id'] ?? null)) {
                        throw new \InvalidArgumentException('Every sticker needs an id');
                    }
                    $editor->update($item['id'], $item);
                }
            }),
            'arrange_stickers' => $this->changeScene($args, static fn(Scene $scene) => (new StickerEditor($scene))->arrange(), Drawing::KIND_STICKERS),
            'get_board' => $this->read($args, $baseUrl),
            'add_elements' => $this->edit($args, static fn(SceneEditor $editor, array $items) => $editor->add($items)),
            'update_elements' => $this->edit($args, static function (SceneEditor $editor, array $items) {
                foreach ($items as $item) {
                    if (!is_string($item['id'] ?? null)) {
                        throw new \InvalidArgumentException('Every element needs an id');
                    }
                    $editor->update($item['id'], $item);
                }
            }),
            'delete_elements' => $this->deleteElements($args),
            'get_view_link' => $this->viewLink($args, $baseUrl),
            'rename_board' => $this->rename($args),
            'delete_board' => $this->deleteBoard($args),
            default => null,
        };
    }

    private function create(array $args, string $baseUrl, string $clientIp, string $kind = Drawing::KIND_DRAWING): array
    {
        $this->limitCreation($clientIp);
        // No cron: expired boards are already unreadable, creation is a good moment to drop them
        $this->drawings->deleteExpired();

        $drawing = new Drawing($this->title($args), $kind);
        $field = match ($kind) {
            Drawing::KIND_STICKERS => 'stickers',
            Drawing::KIND_CHART => 'charts',
            default => 'elements',
        };
        if (!empty($args[$field])) {
            $scene = new Scene([], $drawing->getRevision());
            $editor = match ($kind) {
                Drawing::KIND_STICKERS => new StickerEditor($scene),
                Drawing::KIND_CHART => new ChartEditor($scene),
                default => new SceneEditor($scene),
            };
            $editor->add($this->items($args, $field));
            $drawing->setElements($scene->toArray());
        }
        $this->em->persist($drawing);
        $this->em->flush();

        return [
            'url' => $baseUrl . '/b/' . $drawing->getAccessKey(),
            'revision' => $drawing->getRevision(),
            'elements' => (new Scene($drawing->getElements()))->describe()['elements'],
        ];
    }

    private function read(array $args, string $baseUrl): array
    {
        $since = $args['since_revision'] ?? null;
        if ($since !== null && !is_int($since)) {
            throw new \InvalidArgumentException('since_revision must be an integer');
        }
        $drawing = $this->drawings->findByKey($this->key($args)) ?? throw $this->notFound();
        $scene = (new Scene($drawing->getElements()))->describe($since);
        if ($since === null) {
            unset($scene['deleted_ids']);
        }

        return [
            'kind' => $drawing->getKind(),
            'title' => $drawing->getTitle(),
            'url' => $baseUrl . '/b/' . $drawing->getAccessKey(),
            'revision' => $drawing->getRevision(),
            'expires_at' => $drawing->getExpiresAt()->format('c'),
        ] + $scene;
    }

    /** @param callable(SceneEditor, list<array<string, mixed>>): mixed $change */
    private function edit(array $args, callable $change): array
    {
        $items = $this->items($args);

        return $this->changeScene($args, static fn(Scene $scene) => $change(new SceneEditor($scene), $items), Drawing::KIND_DRAWING);
    }

    /** @param callable(StickerEditor, list<array<string, mixed>>): mixed $change */
    private function editStickers(array $args, callable $change): array
    {
        $items = $this->items($args, 'stickers');

        return $this->changeScene($args, static fn(Scene $scene) => $change(new StickerEditor($scene), $items), Drawing::KIND_STICKERS);
    }

    /** @param callable(ChartEditor, list<array<string, mixed>>): mixed $change */
    private function editCharts(array $args, callable $change): array
    {
        $items = $this->items($args, 'charts');

        return $this->changeScene($args, static fn(Scene $scene) => $change(new ChartEditor($scene), $items), Drawing::KIND_CHART);
    }

    private function deleteElements(array $args): array
    {
        $ids = $args['ids'] ?? null;
        if (!is_array($ids) || !$ids || array_filter($ids, is_string(...)) !== $ids) {
            throw new \InvalidArgumentException('ids must be a non-empty list of strings');
        }
        $missing = [];
        $result = $this->changeScene($args, static function (Scene $scene, bool $plain) use ($ids, &$missing) {
            $editor = new SceneEditor($scene);
            foreach ($ids as $id) {
                if (!($plain ? $scene->remove($id) : $editor->delete($id))) {
                    $missing[] = $id;
                }
            }
        });

        return $result + ($missing ? ['not_found' => $missing] : []);
    }

    /**
     * @param callable(Scene, bool): mixed $change the flag is true for boards without Excalidraw bindings (stickers, charts)
     * @param string|null                  $kind   board kind the tool works with, null for all
     */
    private function changeScene(array $args, callable $change, ?string $kind = null): array
    {
        return $this->drawings->change($this->key($args), static function (Drawing $drawing) use ($change, $kind) {
            if ($kind !== null && $drawing->getKind() !== $kind) {
                throw new \InvalidArgumentException(match ($drawing->getKind()) {
                    Drawing::KIND_STICKERS => 'This is a sticker board: use add_stickers / update_stickers',
                    Drawing::KIND_CHART => 'This is a chart board: use add_charts / update_charts',
                    default => 'This is a drawing board: use add_elements / update_elements',
                });
            }
            $before = $drawing->getRevision();
            $scene = new Scene($drawing->getElements(), $before + 1);
            $change($scene, $drawing->getKind() !== Drawing::KIND_DRAWING);
            if ($scene->isChanged()) {
                $elements = $scene->toArray();
                if (strlen(json_encode($elements, JSON_THROW_ON_ERROR)) > self::MAX_SCENE_BYTES) {
                    throw new \InvalidArgumentException('The board is too large');
                }
                $drawing->setElements($elements);
                $drawing->markEdited();
            }

            $changes = $scene->describe($before);

            return [
                // The user may have edited the board since the agent's last read
                'previous_revision' => $before,
                'revision' => $drawing->getRevision(),
                'changed' => $changes['elements'],
                'deleted_ids' => $changes['deleted_ids'],
            ];
        }) ?? throw $this->notFound();
    }

    private function viewLink(array $args, string $baseUrl): array
    {
        $viewKey = $this->drawings->change($this->key($args), static fn(Drawing $drawing) => $drawing->ensureViewKey()) ?? throw $this->notFound();

        return ['view_url' => $baseUrl . '/v/' . $viewKey];
    }

    private function rename(array $args): array
    {
        $title = $this->title($args);

        return $this->drawings->change($this->key($args), static function (Drawing $drawing) use ($title) {
            $drawing->setTitle($title);
            $drawing->markEdited();

            return ['title' => $drawing->getTitle(), 'revision' => $drawing->getRevision()];
        }) ?? throw $this->notFound();
    }

    private function deleteBoard(array $args): array
    {
        $drawing = $this->drawings->findByKey($this->key($args)) ?? throw $this->notFound();
        $this->em->remove($drawing);
        $this->em->flush();

        return ['deleted' => true];
    }

    private function key(array $args): string
    {
        $board = $args['board'] ?? null;
        if (is_string($board) && str_contains($board, '/v/')) {
            throw new \InvalidArgumentException('This is a view-only link. Ask the user for the edit link (/b/...)');
        }
        if (!is_string($board) || !preg_match('~(?:^|/b/)([\w-]{43})(?:[/?#].*)?$~', trim($board), $m)) {
            throw new \InvalidArgumentException('board must be a board url like https://<this site>/b/<key> or the 43-character key');
        }

        return $m[1];
    }

    private function title(array $args): string
    {
        if (!is_string($args['title'] ?? null)) {
            throw new \InvalidArgumentException('title must be a string');
        }

        return $args['title'];
    }

    /** @return list<array<string, mixed>> */
    private function items(array $args, string $field = 'elements'): array
    {
        $items = $args[$field] ?? null;
        if (!is_array($items) || !$items || !array_is_list($items) || count($items) > self::MAX_BATCH || array_filter($items, is_array(...)) !== $items) {
            throw new \InvalidArgumentException(sprintf('%s must be a list of 1-%d objects', $field, self::MAX_BATCH));
        }

        return $items;
    }

    private function notFound(): \InvalidArgumentException
    {
        return new \InvalidArgumentException('Board not found: the url is wrong, or the board has expired or was deleted');
    }

    /** Creation needs no key, so it is the only call that has to be limited by address. */
    private function limitCreation(string $clientIp): void
    {
        $item = $this->cache->getItem('boards_created_' . hash('sha256', $clientIp . date('YmdH')));
        $count = (int) $item->get();
        if ($count >= self::BOARDS_PER_HOUR) {
            throw new \InvalidArgumentException('Too many new boards from this address, try again in an hour or reuse an existing board');
        }
        $this->cache->save($item->set($count + 1)->expiresAfter(3600));
    }

    private function tool(string $name, string $title, string $description, array $properties, array $required, bool $readOnly = false, bool $destructive = false): array
    {
        return [
            'name' => $name,
            'title' => $title,
            'description' => $description,
            'inputSchema' => ['type' => 'object', 'properties' => $properties, 'required' => $required],
            'annotations' => ['readOnlyHint' => $readOnly, 'destructiveHint' => $destructive, 'openWorldHint' => false],
        ];
    }

    private function elementSchema(array $required, array $properties): array
    {
        $number = ['type' => 'number'];
        $color = ['type' => 'string', 'description' => 'Hex color, CSS color name or "transparent"'];
        $heads = ['type' => 'string', 'enum' => ['none', 'arrow', 'triangle', 'dot', 'bar', 'diamond']];

        return ['type' => 'object', 'required' => $required, 'properties' => $properties + [
            'x' => $number,
            'y' => $number,
            'width' => $number,
            'height' => $number,
            'text' => ['type' => 'string', 'description' => 'Text of the element, or the label inside a shape / on an arrow. Empty string removes a label'],
            'from' => ['type' => 'string', 'description' => 'Arrows: id of the shape it starts at. Empty string detaches'],
            'to' => ['type' => 'string', 'description' => 'Arrows: id of the shape it points to. Empty string detaches'],
            'points' => [
                'type' => 'array',
                'description' => 'arrow, line, freedraw: [[x, y], ...] in absolute board coordinates. Not needed for an arrow with from and to; pass 3 or more points to route it around shapes',
                'items' => ['type' => 'array', 'items' => $number],
            ],
            'stroke' => $color,
            'background' => $color,
            'text_color' => $color + [],
            'font_size' => ['type' => 'number', 'description' => 'Default 20, arrow labels 16'],
            'font' => ['type' => 'string', 'enum' => array_keys(SceneEditor::FONTS)],
            'stroke_width' => $number,
            'stroke_style' => ['type' => 'string', 'enum' => ['solid', 'dashed', 'dotted']],
            'fill_style' => ['type' => 'string', 'enum' => ['solid', 'hachure', 'cross-hatch', 'zigzag']],
            'start_arrowhead' => $heads,
            'end_arrowhead' => $heads,
            'opacity' => ['type' => 'number', 'description' => '0-100'],
            'angle' => ['type' => 'number', 'description' => 'Rotation in degrees'],
            'group' => ['type' => 'string', 'description' => 'Elements with the same group name are selected and moved together by the user'],
            'frame' => ['type' => 'string', 'description' => 'Id of the frame this element belongs to; the frame must already exist or stand earlier in the list'],
            'link' => ['type' => 'string', 'description' => 'https:// link opened from the element'],
        ]];
    }
}
