<?php

namespace App\Service;

use App\Entity\Drawing;

/**
 * In-memory list of Excalidraw elements of one board.
 *
 * Every accepted change is stamped in customData: `by` (user|agent) and `rev` (board revision),
 * so an agent can ask "what changed since revision N".
 */
final class Scene
{
    private const TYPES = ['rectangle', 'ellipse', 'diamond', 'text', 'arrow', 'line', 'freedraw', 'image', 'frame', 'embeddable'];
    private const MAX_ELEMENTS = 5000;
    private const TOMBSTONE_MS = 86_400_000;
    /** Never taken from the `changed` list of the board page */
    private const SERVICE_FIELDS = ['id', 'type', 'index', 'version', 'versionNonce', 'updated', 'customData'];
    private const INDEX_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

    /** @var array<string, array<string, mixed>> */
    private array $elements = [];
    private bool $changed = false;

    /**
     * @param list<array<string, mixed>> $elements
     * @param int                        $nextRevision revision the board gets if this scene is saved
     */
    public function __construct(array $elements, private readonly int $nextRevision = 0)
    {
        foreach ($elements as $element) {
            // "id:" prefix: PHP would turn numeric string keys into integers
            $this->elements['id:' . $element['id']] = $element;
        }
    }

    public function isChanged(): bool
    {
        return $this->changed;
    }

    /** @return array<string, mixed>|null */
    public function get(string $id): ?array
    {
        $element = $this->elements['id:' . $id] ?? null;

        return $element && empty($element['isDeleted']) ? $element : null;
    }

    public function idTaken(string $id): bool
    {
        return isset($this->elements['id:' . $id]);
    }

    /** @return list<array<string, mixed>> */
    public function live(): array
    {
        return array_values(array_filter($this->elements, static fn(array $e) => empty($e['isDeleted'])));
    }

    /** Text element bound to a shape or an arrow. */
    public function labelOf(string $id): ?array
    {
        foreach ($this->elements as $element) {
            if (($element['containerId'] ?? null) === $id && empty($element['isDeleted'])) {
                return $element;
            }
        }

        return null;
    }

    /** Saves an element created or modified by the agent. */
    public function put(array $element): void
    {
        $element['version'] = ($this->elements['id:' . $element['id']]['version'] ?? 0) + 1;
        $element['versionNonce'] = random_int(1, 2_147_483_647);
        $element['updated'] = (int) (microtime(true) * 1000);
        $element['index'] ??= $this->nextIndex();
        $this->store($element, 'agent');
    }

    public function remove(string $id): bool
    {
        $element = $this->get($id);
        if (!$element) {
            return false;
        }
        $this->put(['isDeleted' => true] + $element);

        return true;
    }

    /**
     * Applies elements sent by the board page.
     *
     * Stickers and charts come with `changed`, the names of the fields edited on that page: only these
     * are written over the current element, so simultaneous edits of different fields are all kept.
     * Without `changed` (drawings) the whole element wins or loses by the same rule as
     * Excalidraw's reconcileElements: higher version, then lower versionNonce.
     */
    public function mergeFromBrowser(array $incoming, string $kind = Drawing::KIND_DRAWING): void
    {
        foreach ($incoming as $element) {
            if (!$this->isValid($element, $kind)) {
                throw new \InvalidArgumentException('Invalid element');
            }
            $changed = $kind === Drawing::KIND_DRAWING ? null : $element['changed'] ?? null;
            unset($element['changed']);
            $current = $this->elements['id:' . $element['id']] ?? null;
            if ($current && is_array($changed)) {
                $fields = array_diff(array_filter($changed, is_string(...)), self::SERVICE_FIELDS);
                // array_replace keeps the key order of $current, so the strict comparison sees only values
                $merged = array_replace($current, array_intersect_key($element, array_flip($fields)));
                if ($merged === $current) {
                    continue;
                }
                // Always a new stamp: the result may differ from what any of the pages has
                $merged['version'] = max($current['version'], $element['version']) + 1;
                $merged['versionNonce'] = random_int(1, 2_147_483_647);
                $merged['updated'] = (int) (microtime(true) * 1000);
                $this->store($merged, 'user');
                continue;
            }
            if ($current) {
                $order = $element['version'] <=> $current['version'];
                if ($order < 0 || ($order === 0 && $element['versionNonce'] >= $current['versionNonce'])) {
                    continue;
                }
            }
            if (!is_string($element['index'] ?? null) || !preg_match('/^[A-Za-z][0-9A-Za-z]*$/', $element['index'])) {
                $element['index'] = $current['index'] ?? $this->nextIndex();
            }
            $this->store($element, 'user');
        }
    }

    /** @return list<array<string, mixed>> elements in drawing order, old tombstones dropped */
    public function toArray(): array
    {
        $oldest = (int) (microtime(true) * 1000) - self::TOMBSTONE_MS;
        $elements = array_values(array_filter(
            $this->elements,
            static fn(array $e) => empty($e['isDeleted']) || ($e['updated'] ?? 0) > $oldest,
        ));
        if (count($elements) > self::MAX_ELEMENTS) {
            throw new \InvalidArgumentException(sprintf('A board can hold at most %d elements', self::MAX_ELEMENTS));
        }
        usort($elements, static fn(array $a, array $b) => strcmp($a['index'] ?? '', $b['index'] ?? '') ?: strcmp($a['id'], $b['id']));

        return $elements;
    }

    /**
     * Compact description for the agent: absolute coordinates, labels folded into their shapes.
     *
     * @return array{elements: list<array<string, mixed>>, deleted_ids: list<string>}
     */
    public function describe(?int $sinceRevision = null): array
    {
        $labels = [];
        foreach ($this->live() as $element) {
            if (!empty($element['containerId'])) {
                $labels['id:' . $element['containerId']] = $element;
            }
        }

        $result = [];
        $deleted = [];
        foreach ($this->toArray() as $element) {
            $rev = $element['customData']['rev'] ?? 0;
            $label = $labels['id:' . $element['id']] ?? null;
            $lastRev = max($rev, $label['customData']['rev'] ?? 0);

            if (!empty($element['isDeleted'])) {
                if ($sinceRevision !== null && $rev > $sinceRevision) {
                    $deleted[] = $element['id'];
                }
                continue;
            }
            // Labels are reported as `text` of their container
            if (!empty($element['containerId']) && $this->get($element['containerId'])) {
                continue;
            }
            if ($sinceRevision !== null && $lastRev <= $sinceRevision) {
                continue;
            }

            $lastEdited = $label && ($label['customData']['rev'] ?? 0) > $rev ? $label : $element;
            $result[] = $this->describeElement($element, $label) + [
                'changed_by' => $lastEdited['customData']['by'] ?? 'user',
                'changed_in_revision' => $lastRev,
            ];
        }

        return ['elements' => $result, 'deleted_ids' => $deleted];
    }

    private function describeElement(array $e, ?array $label): array
    {
        if ($e['type'] === 'chart') {
            return $this->describeChart($e);
        }
        $out = [
            'id' => $e['id'],
            'type' => empty($e['customData']['note']) ? $e['type'] : 'note',
            'x' => round($e['x']),
            'y' => round($e['y']),
            'width' => round($e['width']),
            'height' => round($e['height']),
            'text' => $label['originalText'] ?? $label['text'] ?? $e['originalText'] ?? $e['text'] ?? $e['name'] ?? null,
            'tags' => $e['tags'] ?? null,
            'color' => $e['color'] ?? null,
            'stroke' => $e['strokeColor'] ?? null,
            'background' => ($e['backgroundColor'] ?? 'transparent') === 'transparent' ? null : $e['backgroundColor'],
            'font_size' => $label['fontSize'] ?? $e['fontSize'] ?? null,
            'angle' => empty($e['angle']) ? null : round(rad2deg($e['angle'])),
            'from' => $e['startBinding']['elementId'] ?? null,
            'to' => $e['endBinding']['elementId'] ?? null,
            'group' => $e['groupIds'][0] ?? null,
            'frame' => $e['frameId'] ?? null,
            'link' => $e['link'] ?? null,
        ] + $this->describeStyle($e, $label);

        if (!empty($e['points'])) {
            // Freehand strokes contain hundreds of points; about 40 are enough to see the shape
            $step = max(1, (int) ceil(count($e['points']) / 40));
            $last = count($e['points']) - 1;
            $points = array_filter($e['points'], static fn(int $i) => $i % $step === 0 || $i === $last, ARRAY_FILTER_USE_KEY);
            $out['points'] = array_map(
                static fn(array $p) => [round($e['x'] + $p[0]), round($e['y'] + $p[1])],
                array_values($points),
            );
        }

        return array_filter($out, static fn(mixed $v) => $v !== null);
    }

    /** A chart card under the names the chart tools accept. */
    private function describeChart(array $e): array
    {
        $out = ['id' => $e['id'], 'type' => $e['format'], 'title' => $e['title'], 'width' => round($e['width']), 'height' => round($e['height'])];
        if ($e['format'] !== ChartEditor::ECHARTS) {
            return $out + ['code' => $e['source']];
        }
        // The user edits the option as text in the browser, so it may be broken at the moment
        // Decoded into objects, not arrays: {} and [] must reach the agent as they are
        $option = json_decode($e['source']);

        return $out + ($option instanceof \stdClass
            ? ['option' => $option]
            : ['code' => $e['source'], 'error' => 'The option is not valid JSON right now: the user is editing it or left a mistake']);
    }

    /** Styles under the names the tools accept; defaults are left out, get_board lists them. */
    private function describeStyle(array $e, ?array $label): array
    {
        $unless = static fn(mixed $value, mixed $default) => $value === null || $value == $default ? null : $value;
        $family = $label['fontFamily'] ?? $e['fontFamily'] ?? null;
        // Excalidraw renames "dot" to "circle" on load
        $head = static fn(?string $head) => $head === 'circle' ? 'dot' : ($head ?? 'none');
        $isArrow = $e['type'] === 'arrow';

        return [
            'text_color' => $unless($label['strokeColor'] ?? ($e['type'] === 'text' ? $e['strokeColor'] ?? null : null), '#1e1e1e'),
            'font' => $family === null ? null : $unless(array_search($family, SceneEditor::FONTS, true) ?: 'other', 'normal'),
            'stroke_width' => $unless($e['strokeWidth'] ?? null, 2),
            'stroke_style' => $unless($e['strokeStyle'] ?? null, 'solid'),
            'fill_style' => ($e['backgroundColor'] ?? 'transparent') === 'transparent' ? null : $unless($e['fillStyle'] ?? null, 'solid'),
            'opacity' => $unless($e['opacity'] ?? null, 100),
            'start_arrowhead' => $isArrow ? $unless($head($e['startArrowhead'] ?? null), 'none') : null,
            'end_arrowhead' => $isArrow ? $unless($head($e['endArrowhead'] ?? null), 'arrow') : null,
        ];
    }

    private function store(array $element, string $by): void
    {
        // Excalidraw has no notes, so the flag tells them from rectangles
        $isNote = $element['type'] === 'rectangle' && ($element['customData']['note'] ?? null) === true;
        $element['customData'] = ['by' => $by, 'rev' => $this->nextRevision] + ($isNote ? ['note' => true] : []);
        $this->elements['id:' . $element['id']] = $element;
        $this->changed = true;
    }

    private function isValid(mixed $e, string $kind): bool
    {
        $stickers = $kind === Drawing::KIND_STICKERS;
        $types = match ($kind) {
            Drawing::KIND_STICKERS => ['sticker'],
            Drawing::KIND_CHART => ['chart'],
            default => self::TYPES,
        };
        if (
            !is_array($e) || !is_string($e['id'] ?? null) || !preg_match('/^[\w:.-]{1,100}$/', $e['id'])
            || !in_array($e['type'] ?? null, $types, true)
            || !is_int($e['version'] ?? null) || !is_int($e['versionNonce'] ?? null)
        ) {
            return false;
        }
        foreach (['x', 'y', 'width', 'height'] as $field) {
            if (!is_int($e[$field] ?? null) && !is_float($e[$field] ?? null)) {
                return false;
            }
        }
        if ($kind === Drawing::KIND_CHART) {
            return in_array($e['format'] ?? null, ChartEditor::FORMATS, true)
                && is_string($e['title'] ?? null) && mb_strlen($e['title']) <= 255
                && is_string($e['source'] ?? null) && strlen($e['source']) <= ChartEditor::MAX_SOURCE_BYTES;
        }
        if ($stickers) {
            return is_string($e['text'] ?? null) && mb_strlen($e['text']) <= 5000
                && is_array($e['tags'] ?? null) && array_is_list($e['tags']) && array_filter($e['tags'], is_string(...)) === $e['tags']
                && is_string($e['color'] ?? null) && preg_match('/^#[0-9a-f]{6}$/i', $e['color']) === 1;
        }
        foreach ($e['points'] ?? [] as $point) {
            if (!is_array($point) || !is_numeric($point[0] ?? null) || !is_numeric($point[1] ?? null)) {
                return false;
            }
        }

        return true;
    }

    /** @return list<string> ascending layer positions above everything on the board */
    public function reserveIndexes(int $count): array
    {
        $indexes = [];
        $last = '';
        while (count($indexes) < $count) {
            $indexes[] = $last = $this->nextIndex($last);
        }

        return $indexes;
    }

    /** Next fractional index after $last and the topmost element (integer part of the fractional-indexing format). */
    private function nextIndex(string $last = ''): string
    {
        foreach ($this->elements as $element) {
            if (strcmp($element['index'] ?? '', $last) > 0) {
                $last = $element['index'];
            }
        }
        if ($last === '') {
            return 'a0';
        }

        $head = $last[0];
        $length = ctype_lower($head) ? ord($head) - ord('a') + 1 : ord('Z') - ord($head) + 1;
        $digits = str_pad(substr($last, 1, $length), $length, '0');
        for ($i = $length - 1; $i >= 0; --$i) {
            $value = strpos(self::INDEX_DIGITS, $digits[$i]) + 1;
            if ($value < 62) {
                $digits[$i] = self::INDEX_DIGITS[$value];

                return $head . $digits;
            }
            $digits[$i] = '0';
        }
        if ($head === 'Z') {
            return 'a0';
        }
        $next = chr(ord($head) + 1);

        return $next . (ctype_lower($next) ? $digits . '0' : substr($digits, 0, -1));
    }
}
