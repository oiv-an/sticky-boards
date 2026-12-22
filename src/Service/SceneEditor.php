<?php

namespace App\Service;

/**
 * Applies the agent's simplified shape specs to a Scene as valid Excalidraw elements.
 * Text sizes are estimates: the browser re-measures them with real fonts on load.
 */
final class SceneEditor
{
    public const FONTS = ['normal' => 6, 'hand' => 5, 'code' => 8];
    private const LINE_HEIGHTS = [5 => 1.25, 6 => 1.35, 8 => 1.25];
    private const CONTAINERS = ['rectangle', 'ellipse', 'diamond'];
    private const LINEAR = ['arrow', 'line'];
    private const PADDING = 10;
    private const ARROW_GAP = 5;

    /** @var array<string, array{0: string, 1: string}> layers of new elements and of their labels */
    private array $layers = [];

    public function __construct(private readonly Scene $scene) {}

    /**
     * @param list<array<string, mixed>> $specs
     * @return list<string> ids of the new elements, in the order of $specs
     */
    public function add(array $specs): array
    {
        $ids = [];
        foreach ($specs as $i => $spec) {
            $ids[$i] = $spec['id'] ?? bin2hex(random_bytes(6));
            if (!is_string($ids[$i]) || !preg_match('/^[\w-]{1,60}$/', $ids[$i])) {
                throw new \InvalidArgumentException('id: use 1-60 characters A-Z a-z 0-9 _ -');
            }
            if ($this->scene->get($ids[$i])) {
                throw new \InvalidArgumentException(sprintf('id "%s" already exists on this board, use update_elements', $ids[$i]));
            }
        }
        if (count(array_unique($ids)) !== count($ids)) {
            throw new \InvalidArgumentException('Duplicate ids in one call');
        }

        // Layers follow the order of $specs, whatever the order of creation below
        $indexes = $this->scene->reserveIndexes(2 * count($ids));
        foreach (array_values($ids) as $n => $id) {
            $this->layers['id:' . $id] = [$indexes[2 * $n], $indexes[2 * $n + 1]];
        }

        // Arrows are created last so that they can refer to shapes from the same call
        foreach ([false, true] as $linearPass) {
            foreach ($specs as $i => $spec) {
                if (in_array($spec['type'] ?? null, self::LINEAR, true) === $linearPass) {
                    $this->create($ids[$i], $spec);
                }
            }
        }

        return array_values($ids);
    }

    /** @param array<string, mixed> $patch */
    public function update(string $id, array $patch): void
    {
        $e = $this->scene->get($id) ?? throw new \InvalidArgumentException(sprintf('No element with id "%s"', $id));
        if (!empty($e['containerId'])) {
            throw new \InvalidArgumentException(sprintf('"%s" is a label, set `text` on "%s" instead', $id, $e['containerId']));
        }
        $this->apply($e, $patch);
    }

    public function delete(string $id): bool
    {
        $e = $this->scene->get($id);
        if (!$e) {
            return false;
        }
        if ($label = $this->scene->labelOf($id)) {
            $this->scene->remove($label['id']);
        }
        foreach ($this->scene->live() as $other) {
            $before = $other;
            foreach (['startBinding', 'endBinding'] as $side) {
                if (($other[$side]['elementId'] ?? null) === $id) {
                    $other[$side] = null;
                }
            }
            if (($other['frameId'] ?? null) === $id) {
                $other['frameId'] = null;
            }
            $other['boundElements'] = $this->withoutBound($other, $id);
            if ($other != $before) {
                $this->scene->put($other);
            }
        }

        return $this->scene->remove($id);
    }

    private function create(string $id, array $spec): void
    {
        $type = $spec['type'] ?? null;
        $isNote = $type === 'note';
        $type = $isNote ? 'rectangle' : $type;
        if (!in_array($type, [...self::CONTAINERS, ...self::LINEAR, 'text', 'freedraw', 'frame'], true)) {
            throw new \InvalidArgumentException('type must be one of: rectangle, ellipse, diamond, note, text, arrow, line, freedraw, frame');
        }

        $text = isset($spec['text']) ? $this->string($spec, 'text', 5000) : '';

        $e = [
            'id' => $id,
            'index' => $this->layers['id:' . $id][0],
            'type' => $type,
            'x' => 0,
            'y' => 0,
            'width' => 0,
            'height' => 0,
            'angle' => 0,
            'strokeColor' => $type === 'frame' ? '#bbbbbb' : '#1e1e1e',
            'backgroundColor' => $isNote ? '#ffec99' : 'transparent',
            'fillStyle' => 'solid',
            'strokeWidth' => 2,
            'strokeStyle' => 'solid',
            'roughness' => $isNote || $type === 'frame' ? 0 : 1,
            'opacity' => 100,
            'groupIds' => [],
            'frameId' => null,
            'roundness' => $type === 'rectangle' && !$isNote ? ['type' => 3] : null,
            'seed' => random_int(1, 2_147_483_647),
            'isDeleted' => false,
            'boundElements' => [],
            'link' => null,
            'locked' => false,
            'customData' => ['note' => $isNote],
        ];

        if (in_array($type, self::CONTAINERS, true)) {
            $textWidth = $this->textWidth($text, $spec['font_size'] ?? 20);
            $e['width'] = $isNote ? 200 : max(160, min(320, $textWidth * $this->innerRatio($type, true) + 4 * self::PADDING));
            $e['height'] = $isNote ? 200 : 80;
        } elseif ($type === 'text') {
            $e += [
                'text' => '',
                'originalText' => '',
                'fontSize' => 20,
                'fontFamily' => self::FONTS['normal'],
                'lineHeight' => 1.35,
                'textAlign' => 'left',
                'verticalAlign' => 'top',
                'containerId' => null,
                'autoResize' => true,
            ];
            if (trim($text) === '') {
                throw new \InvalidArgumentException('A text element needs non-empty `text`');
            }
        } elseif ($type === 'frame') {
            $e = ['width' => 600, 'height' => 400, 'name' => null] + $e;
        } else {
            if (empty($spec['points']) && !($type === 'arrow' && isset($spec['from'], $spec['to']))) {
                throw new \InvalidArgumentException(sprintf('%s needs `points`%s', $type, $type === 'arrow' ? ' or both `from` and `to`' : ''));
            }
            $e += ['points' => [[0, 0], [0, 0]], 'lastCommittedPoint' => null];
            $e += $type === 'freedraw'
                ? ['pressures' => [], 'simulatePressure' => true]
                : [
                    'startBinding' => null,
                    'endBinding' => null,
                    'startArrowhead' => null,
                    'endArrowhead' => $type === 'arrow' ? 'arrow' : null,
                ];
            if ($type === 'arrow') {
                $e['elbowed'] = false;
            }
        }

        $this->apply($e, $spec);
    }

    /** Shared by create and update: validates the patch, saves the element and everything attached to it. */
    private function apply(array $e, array $patch): void
    {
        $old = $e;
        $type = $e['type'];
        foreach (['x', 'y'] as $field) {
            if (isset($patch[$field])) {
                $e[$field] = $this->number($patch, $field, -1_000_000, 1_000_000);
            }
        }
        if (!isset($e['points'])) {
            foreach (['width', 'height'] as $field) {
                if (isset($patch[$field])) {
                    $e[$field] = $this->number($patch, $field, 1, 50_000);
                }
            }
        }
        foreach (['stroke' => 'strokeColor', 'background' => 'backgroundColor'] as $from => $to) {
            if (isset($patch[$from])) {
                $e[$to] = $this->color($patch, $from);
            }
        }
        if (isset($patch['stroke_width'])) {
            $e['strokeWidth'] = $this->number($patch, 'stroke_width', 0.5, 20);
        }
        if (isset($patch['stroke_style'])) {
            $e['strokeStyle'] = $this->oneOf($patch, 'stroke_style', ['solid', 'dashed', 'dotted']);
        }
        if (isset($patch['fill_style'])) {
            $e['fillStyle'] = $this->oneOf($patch, 'fill_style', ['solid', 'hachure', 'cross-hatch', 'zigzag']);
        }
        if (isset($patch['opacity'])) {
            $e['opacity'] = $this->number($patch, 'opacity', 0, 100);
        }
        if (isset($patch['angle'])) {
            $e['angle'] = deg2rad($this->number($patch, 'angle', -360, 360));
        }
        if (isset($patch['group'])) {
            $group = $this->string($patch, 'group', 60);
            $e['groupIds'] = $group === '' ? [] : [$group];
        }
        if (isset($patch['frame'])) {
            $frame = $this->string($patch, 'frame', 100);
            if ($frame !== '' && ($this->scene->get($frame)['type'] ?? null) !== 'frame') {
                throw new \InvalidArgumentException(sprintf('No frame with id "%s"', $frame));
            }
            $e['frameId'] = $frame === '' ? null : $frame;
        }
        if (isset($patch['link'])) {
            $link = $this->string($patch, 'link', 2000);
            if ($link !== '' && !preg_match('~^https?://~i', $link)) {
                throw new \InvalidArgumentException('link must start with http:// or https://');
            }
            $e['link'] = $link === '' ? null : $link;
        }
        $text = isset($patch['text']) ? $this->string($patch, 'text', 5000) : null;

        if (isset($e['points'])) {
            $this->applyLinear($e, $patch, $text);

            return;
        }
        if ($type === 'text') {
            $this->applyText($e, $patch, $text);
            $this->rerouteArrows($e['id']);

            return;
        }
        if ($type === 'frame') {
            $e['name'] = $text ?? $e['name'];
            $this->scene->put($e);
            $this->moveFrameChildren($e, $e['x'] - $old['x'], $e['y'] - $old['y']);
            $this->rerouteArrows($e['id']);

            return;
        }

        $this->scene->put($e);
        if (in_array($type, self::CONTAINERS, true)) {
            $this->layoutLabel($e['id'], $text, $patch);
        }
        $this->rerouteArrows($e['id']);
    }

    private function applyText(array $e, array $patch, ?string $text): void
    {
        [$e['fontSize'], $e['fontFamily'], $e['lineHeight']] = $this->font($patch, $e);
        if (isset($patch['text_color'])) {
            $e['strokeColor'] = $this->color($patch, 'text_color');
        }
        if (isset($patch['width'])) {
            $e['autoResize'] = false;
        }
        if ($text !== null || isset($patch['font_size']) || isset($patch['font']) || isset($patch['width'])) {
            $e['originalText'] = $text ?? $e['originalText'];
            $e['text'] = $e['autoResize'] ? $e['originalText'] : $this->wrap($e['originalText'], $e['width'], $e['fontSize']);
            if ($e['autoResize']) {
                $e['width'] = $this->textWidth($e['text'], $e['fontSize']);
            }
            $e['height'] = $this->textHeight($e);
        }
        $this->scene->put($e);
    }

    private function applyLinear(array $e, array $patch, ?string $text): void
    {
        if (isset($patch['points'])) {
            $points = $patch['points'];
            if (!is_array($points) || count($points) < 2 || count($points) > 2000) {
                throw new \InvalidArgumentException('points: pass 2-2000 [x, y] pairs in absolute board coordinates');
            }
            $points = array_map(function (mixed $p, int $i) {
                if (!is_array($p) || !array_is_list($p) || count($p) !== 2) {
                    throw new \InvalidArgumentException(sprintf('points[%d] must be [x, y]', $i));
                }

                return [
                    $this->number($p, 0, -1_000_000, 1_000_000, "points[$i] x"),
                    $this->number($p, 1, -1_000_000, 1_000_000, "points[$i] y"),
                ];
            }, array_values($points), array_keys(array_values($points)));
            $e = $this->withPoints($e, $points);
        }

        if ($e['type'] === 'arrow') {
            foreach (['start_arrowhead' => 'startArrowhead', 'end_arrowhead' => 'endArrowhead'] as $from => $to) {
                if (isset($patch[$from])) {
                    $head = $this->oneOf($patch, $from, ['none', 'arrow', 'triangle', 'dot', 'bar', 'diamond']);
                    $e[$to] = $head === 'none' ? null : $head;
                }
            }
            foreach (['from' => 'startBinding', 'to' => 'endBinding'] as $field => $side) {
                if (isset($patch[$field])) {
                    $e = $this->bind($e, $side, $this->string($patch, $field, 100));
                }
            }
            $e = $this->route($e);
        }

        $this->scene->put($e);
        if ($e['type'] === 'arrow') {
            $this->layoutLabel($e['id'], $text, $patch);
        } elseif ($text) {
            throw new \InvalidArgumentException(sprintf('%s cannot have text, add a text element', $e['type']));
        }
    }

    /** Points a side of the arrow at another element; an empty target detaches it. */
    private function bind(array $arrow, string $side, string $targetId): array
    {
        $target = null;
        if ($targetId !== '') {
            $target = $this->scene->get($targetId);
            if (!$target || isset($target['points']) || !empty($target['containerId'])) {
                throw new \InvalidArgumentException(sprintf('Arrow cannot be attached to "%s": no such shape', $targetId));
            }
        }

        $previousId = $arrow[$side]['elementId'] ?? null;
        $arrow[$side] = $target ? ['elementId' => $targetId, 'focus' => 0, 'gap' => self::ARROW_GAP] : null;
        $arrow['elbowed'] = false;

        $stillUsed = [$arrow['startBinding']['elementId'] ?? null, $arrow['endBinding']['elementId'] ?? null];
        if ($previousId && !in_array($previousId, $stillUsed, true) && $previous = $this->scene->get($previousId)) {
            $previous['boundElements'] = $this->withoutBound($previous, $arrow['id']);
            $this->scene->put($previous);
        }
        if ($target) {
            $target['boundElements'] = [...$this->withoutBound($target, $arrow['id']), ['id' => $arrow['id'], 'type' => 'arrow']];
            $this->scene->put($target);
        }

        return $arrow;
    }

    private function rerouteArrows(string $shapeId): void
    {
        foreach ($this->scene->live() as $e) {
            if (
                $e['type'] === 'arrow'
                && in_array($shapeId, [$e['startBinding']['elementId'] ?? null, $e['endBinding']['elementId'] ?? null], true)
            ) {
                $this->scene->put($this->route($e));
                $this->layoutLabel($e['id'], null, []);
            }
        }
    }

    /** Recalculates the attached ends of an arrow, keeping its middle points. */
    private function route(array $e): array
    {
        $start = isset($e['startBinding']) ? $this->scene->get($e['startBinding']['elementId']) : null;
        $end = isset($e['endBinding']) ? $this->scene->get($e['endBinding']['elementId']) : null;
        if (!$start && !$end) {
            return $e;
        }

        $points = array_map(static fn(array $p) => [$e['x'] + $p[0], $e['y'] + $p[1]], $e['points']);
        $last = count($points) - 1;

        if (!empty($e['elbowed'])) {
            // Elbow arrows are drawn only by the user: keep their anchors, rebuild the right angles
            $anchor = static fn(array $shape, array $binding) => [
                $shape['x'] + $shape['width'] * ($binding['fixedPoint'][0] ?? 0.5),
                $shape['y'] + $shape['height'] * ($binding['fixedPoint'][1] ?? 0.5),
            ];
            $a = $start ? $anchor($start, $e['startBinding']) : $points[0];
            $b = $end ? $anchor($end, $e['endBinding']) : $points[$last];
            $middle = ($a[0] + $b[0]) / 2;
            $e['fixedSegments'] = null;

            return $this->withPoints($e, [$a, [$middle, $a[1]], [$middle, $b[1]], $b]);
        }

        $from = $last > 1 ? $points[1] : ($end ? $this->center($end) : $points[$last]);
        $to = $last > 1 ? $points[$last - 1] : ($start ? $this->center($start) : $points[0]);
        if ($start) {
            $points[0] = $this->edge($start, $from);
        }
        if ($end) {
            $points[$last] = $this->edge($end, $to);
        }

        return $this->withPoints($e, $points);
    }

    /** Point on the outline of a shape in the direction of $target. */
    private function edge(array $shape, array $target): array
    {
        [$cx, $cy] = $this->center($shape);
        $dx = $target[0] - $cx;
        $dy = $target[1] - $cy;
        $distance = hypot($dx, $dy);
        if ($distance < 1) {
            return [$cx, $cy];
        }
        $rx = abs($dx) / max(1, $shape['width'] / 2);
        $ry = abs($dy) / max(1, $shape['height'] / 2);
        $scale = 1 / match ($shape['type']) {
            'ellipse' => hypot($rx, $ry),
            'diamond' => $rx + $ry,
            default => max($rx, $ry),
        } + self::ARROW_GAP / $distance;

        return [$cx + $dx * $scale, $cy + $dy * $scale];
    }

    private function center(array $e): array
    {
        return [$e['x'] + $e['width'] / 2, $e['y'] + $e['height'] / 2];
    }

    /** @param list<array{0: float, 1: float}> $points absolute coordinates */
    private function withPoints(array $e, array $points): array
    {
        [$x, $y] = $points[0];
        $e['x'] = $x;
        $e['y'] = $y;
        $e['points'] = array_map(static fn(array $p) => [$p[0] - $x, $p[1] - $y], $points);
        $xs = array_column($points, 0);
        $ys = array_column($points, 1);
        $e['width'] = max($xs) - min($xs);
        $e['height'] = max($ys) - min($ys);

        return $e;
    }

    /** Creates, updates or removes the text inside a shape or on an arrow; grows the shape to fit it. */
    private function layoutLabel(string $containerId, ?string $text, array $patch): void
    {
        $container = $this->scene->get($containerId);
        $label = $this->scene->labelOf($containerId);
        $text ??= $label['originalText'] ?? $label['text'] ?? '';
        if (trim($text) === '') {
            if ($label) {
                $container['boundElements'] = $this->withoutBound($container, $label['id']);
                $this->scene->put($container);
                $this->scene->remove($label['id']);
            }

            return;
        }

        $isArrow = $container['type'] === 'arrow';
        $label ??= [
            'id' => $containerId . '.label',
            'index' => $this->layers['id:' . $containerId][1] ?? null,
            'type' => 'text',
            'angle' => 0,
            'strokeColor' => '#1e1e1e',
            'backgroundColor' => 'transparent',
            'fillStyle' => 'solid',
            'strokeWidth' => 2,
            'strokeStyle' => 'solid',
            'roughness' => 1,
            'opacity' => 100,
            'roundness' => null,
            'seed' => random_int(1, 2_147_483_647),
            'isDeleted' => false,
            'boundElements' => [],
            'link' => null,
            'locked' => false,
            'fontSize' => $isArrow ? 16 : 20,
            'fontFamily' => self::FONTS['normal'],
            'lineHeight' => 1.35,
            'textAlign' => 'center',
            'verticalAlign' => 'middle',
            'containerId' => $containerId,
            'autoResize' => true,
        ];
        [$label['fontSize'], $label['fontFamily'], $label['lineHeight']] = $this->font($patch, $label);
        if (isset($patch['text_color'])) {
            $label['strokeColor'] = $this->color($patch, 'text_color');
        }
        $label['groupIds'] = $container['groupIds'] ?? [];
        $label['frameId'] = $container['frameId'] ?? null;
        $label['angle'] = $isArrow ? 0 : $container['angle'];

        $ratio = $this->innerRatio($container['type'], false);
        $maxWidth = $isArrow
            ? max(120, hypot($container['width'], $container['height']) * 0.7)
            : max($label['fontSize'], $container['width'] * $ratio - 2 * self::PADDING);
        $label['originalText'] = $text;
        $label['text'] = $this->wrap($text, $maxWidth, $label['fontSize']);
        $label['width'] = min($maxWidth, $this->textWidth($label['text'], $label['fontSize']));
        $label['height'] = $this->textHeight($label);

        $bound = [...$this->withoutBound($container, $label['id']), ['id' => $label['id'], 'type' => 'text']];
        $height = $isArrow ? $container['height'] : max($container['height'], ($label['height'] + 2 * self::PADDING) / $ratio);
        if ($bound != ($container['boundElements'] ?? []) || $height > $container['height']) {
            $container['boundElements'] = $bound;
            $container['height'] = $height;
            $this->scene->put($container);
        }

        [$cx, $cy] = $isArrow ? $this->pathMiddle($container) : $this->center($container);
        $label['x'] = $cx - $label['width'] / 2;
        $label['y'] = $cy - $label['height'] / 2;
        if (!$isArrow && $label['verticalAlign'] !== 'middle') {
            $label['y'] = $label['verticalAlign'] === 'top'
                ? $container['y'] + self::PADDING
                : $container['y'] + $container['height'] - $label['height'] - self::PADDING;
        }
        $this->scene->put($label);
    }

    private function pathMiddle(array $e): array
    {
        $count = count($e['points']);
        $a = $e['points'][intdiv($count - 1, 2)];
        $b = $e['points'][intdiv($count, 2)];

        return [$e['x'] + ($a[0] + $b[0]) / 2, $e['y'] + ($a[1] + $b[1]) / 2];
    }

    private function moveFrameChildren(array $frame, float $dx, float $dy): void
    {
        if (!$dx && !$dy) {
            return;
        }
        $children = array_filter($this->scene->live(), static fn(array $e) => ($e['frameId'] ?? null) === $frame['id']);
        foreach ($children as $child) {
            $child['x'] += $dx;
            $child['y'] += $dy;
            $this->scene->put($child);
        }
        foreach ($children as $child) {
            if (!isset($child['points'])) {
                $this->rerouteArrows($child['id']);
            }
        }
    }

    /** @return list<array{id: string, type: string}> */
    private function withoutBound(array $e, string $id): array
    {
        return array_values(array_filter($e['boundElements'] ?? [], static fn(array $b) => $b['id'] !== $id));
    }

    /** Share of the shape's side usable for text ($inverse: how much bigger the shape must be). */
    private function innerRatio(string $type, bool $inverse): float
    {
        $ratio = match ($type) {
            'ellipse' => M_SQRT1_2,
            'diamond' => 0.5,
            default => 1.0,
        };

        return $inverse ? 1 / $ratio : $ratio;
    }

    private function font(array $patch, array $current): array
    {
        $size = isset($patch['font_size']) ? $this->number($patch, 'font_size', 6, 400) : $current['fontSize'];
        if (!isset($patch['font'])) {
            return [$size, $current['fontFamily'], $current['lineHeight']];
        }
        $family = self::FONTS[$this->oneOf($patch, 'font', array_keys(self::FONTS))];

        return [$size, $family, self::LINE_HEIGHTS[$family]];
    }

    private function textWidth(string $text, mixed $fontSize): float
    {
        $size = is_numeric($fontSize) ? (float) $fontSize : 20;

        return max(array_map(mb_strlen(...), explode("\n", $text))) * $size * 0.6;
    }

    private function textHeight(array $e): float
    {
        return (substr_count($e['text'], "\n") + 1) * $e['fontSize'] * $e['lineHeight'];
    }

    private function wrap(string $text, float $maxWidth, float $fontSize): string
    {
        $limit = max(1, (int) floor($maxWidth / ($fontSize * 0.6)));
        $lines = [];
        foreach (explode("\n", $text) as $paragraph) {
            $line = '';
            foreach (explode(' ', $paragraph) as $word) {
                $candidate = $line === '' ? $word : $line . ' ' . $word;
                if (mb_strlen($candidate) <= $limit) {
                    $line = $candidate;
                    continue;
                }
                if ($line !== '') {
                    $lines[] = $line;
                }
                $parts = mb_str_split($word, $limit);
                $line = array_pop($parts) ?? '';
                array_push($lines, ...$parts);
            }
            $lines[] = $line;
        }

        return implode("\n", $lines);
    }

    private function number(array $data, string|int $field, float $min, float $max, ?string $label = null): float
    {
        $value = $data[$field];
        if ((!is_int($value) && !is_float($value)) || $value < $min || $value > $max) {
            throw new \InvalidArgumentException(sprintf('%s must be a number from %s to %s', $label ?? $field, $min, $max));
        }

        return (float) $value;
    }

    private function string(array $data, string $field, int $max): string
    {
        if (!is_string($data[$field]) || mb_strlen($data[$field]) > $max) {
            throw new \InvalidArgumentException(sprintf('%s must be a string of at most %d characters', $field, $max));
        }

        return str_replace("\r\n", "\n", $data[$field]);
    }

    private function color(array $data, string $field): string
    {
        $value = $this->string($data, $field, 20);
        if (!preg_match('/^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+)$/i', $value)) {
            throw new \InvalidArgumentException(sprintf('%s must be a hex color like #a5d8ff, a CSS color name or "transparent"', $field));
        }

        return $value;
    }

    private function oneOf(array $data, string $field, array $allowed): string
    {
        if (!in_array($data[$field], $allowed, true)) {
            throw new \InvalidArgumentException(sprintf('%s must be one of: %s', $field, implode(', ', $allowed)));
        }

        return $data[$field];
    }
}
