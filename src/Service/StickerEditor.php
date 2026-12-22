<?php

namespace App\Service;

/** Applies the agent's sticker specs to a Scene of a sticker board. */
final class StickerEditor
{
    public const COLORS = [
        'yellow' => '#ffe98a',
        'orange' => '#ffd0a1',
        'red' => '#ffb8b1',
        'pink' => '#ffc4dd',
        'violet' => '#d9c8ff',
        'blue' => '#b5dcff',
        'green' => '#bdebc4',
        'gray' => '#e6e8ec',
    ];
    private const SIZE = 200;
    private const GAP = 40;
    private const TOPIC_GAP = 160;
    private const CENTER_GAP = 240;
    private const COLUMN_GAP = 120;
    private const COLUMNS = 3;
    private const SHELF_WIDTH = 1600;

    private ?float $shelfTop = null;
    private ?float $shelfRight = null;

    public function __construct(private readonly Scene $scene) {}

    /** @param list<array<string, mixed>> $specs */
    public function add(array $specs): void
    {
        $unplaced = [];
        $seen = [];
        // Layouts place stickers in their own order; the saved order must stay the order of the request,
        // otherwise the next arrange would swap the sides of a topic
        $indexes = $this->scene->reserveIndexes(count($specs));
        foreach ($specs as $spec) {
            $id = $spec['id'] ?? bin2hex(random_bytes(6));
            if (!is_string($id) || !preg_match('/^[\w-]{1,60}$/', $id)) {
                throw new \InvalidArgumentException('id: use 1-60 characters A-Z a-z 0-9 _ -');
            }
            if (isset($seen['id:' . $id]) || $this->scene->get($id)) {
                throw new \InvalidArgumentException(sprintf('id "%s" already exists on this board, use update_stickers', $id));
            }
            $seen['id:' . $id] = true;
            if (isset($spec['x']) !== isset($spec['y'])) {
                throw new \InvalidArgumentException('Pass both x and y, or neither for automatic placement');
            }

            if (!is_string($spec['text'] ?? null) || trim($spec['text']) === '') {
                throw new \InvalidArgumentException(sprintf('Sticker "%s" needs a non-empty text', $id));
            }

            $sticker = $this->apply([
                'id' => $id,
                'type' => 'sticker',
                'x' => 0,
                'y' => 0,
                'width' => self::SIZE,
                'height' => self::SIZE,
                'text' => '',
                'tags' => [],
                'color' => self::COLORS['yellow'],
                'isDeleted' => false,
                'index' => array_shift($indexes),
            ], $spec);

            if (isset($spec['x'])) {
                $this->scene->put($sticker);
            } else {
                $unplaced[] = $sticker;
            }
        }
        $this->place($unplaced);
    }

    /** @param array<string, mixed> $patch */
    public function update(string $id, array $patch): void
    {
        $sticker = $this->scene->get($id) ?? throw new \InvalidArgumentException(sprintf('No sticker with id "%s"', $id));
        if (is_string($patch['text'] ?? null) && trim($patch['text']) === '') {
            throw new \InvalidArgumentException(sprintf('Sticker "%s" needs a non-empty text, use delete_elements to remove it', $id));
        }
        $this->scene->put($this->apply($sticker, $patch));
    }

    /** Lays all stickers out again by topic. */
    public function arrange(): void
    {
        $stickers = $this->scene->live();
        usort($stickers, static fn(array $a, array $b) => strcmp($a['index'] ?? '', $b['index'] ?? '') ?: strcmp($a['id'], $b['id']));
        foreach ($stickers as $sticker) {
            $this->scene->remove($sticker['id']);
        }
        $this->place($stickers);
    }

    private function apply(array $s, array $patch): array
    {
        foreach (['x' => [-1_000_000, 1_000_000], 'y' => [-1_000_000, 1_000_000], 'width' => [120, 1000], 'height' => [100, 3000]] as $field => [$min, $max]) {
            if (!isset($patch[$field])) {
                continue;
            }
            $value = $patch[$field];
            if ((!is_int($value) && !is_float($value)) || $value < $min || $value > $max) {
                throw new \InvalidArgumentException(sprintf('%s must be a number from %d to %d', $field, $min, $max));
            }
            $s[$field] = $value;
        }
        if (isset($patch['text'])) {
            if (!is_string($patch['text']) || mb_strlen($patch['text']) > 5000) {
                throw new \InvalidArgumentException('text must be a string of at most 5000 characters');
            }
            $s['text'] = str_replace("\r\n", "\n", $patch['text']);
        }
        if (isset($patch['tags'])) {
            $s['tags'] = $this->tags($patch['tags']);
        }
        if (isset($patch['color'])) {
            $color = is_string($patch['color']) ? strtolower($patch['color']) : '';
            $color = self::COLORS[$color] ?? $color;
            if (!preg_match('/^#[0-9a-f]{6}$/', $color)) {
                throw new \InvalidArgumentException('color must be one of ' . implode(', ', array_keys(self::COLORS)) . ' or a hex color like #ffeb3b');
            }
            $s['color'] = $color;
        }
        if (!isset($patch['height']) && (isset($patch['text']) || isset($patch['width']))) {
            $s['height'] = $this->estimateHeight($s);
        }

        return $s;
    }

    /** @return list<string> */
    private function tags(mixed $tags): array
    {
        if (!is_array($tags) || count($tags) > 20) {
            throw new \InvalidArgumentException('tags must be a list of at most 20 strings');
        }
        $result = [];
        foreach ($tags as $tag) {
            // The page edits tags as one comma-separated line
            if (!is_string($tag) || mb_strlen($tag) > 60 || str_contains($tag, ',')) {
                throw new \InvalidArgumentException('Each tag is a string of at most 60 characters without commas');
            }
            if (trim($tag) !== '') {
                $result[] = trim($tag);
            }
        }

        return array_values(array_unique($result));
    }

    /** Stickers grow with their text in the browser; this is close enough to avoid overlaps. */
    private function estimateHeight(array $s): int
    {
        $perLine = max(5, (int) floor(($s['width'] - 36) / 8.5));
        $lines = 0;
        foreach (explode("\n", $s['text']) as $line) {
            $lines += max(1, (int) ceil(mb_strlen($line) / $perLine)) + (str_starts_with($line, '#') ? 1 : 0);
        }

        return max(self::SIZE, $lines * 22 + 90);
    }

    /** Main tag first, so that "#auth" and its "auth" stickers share one topic. */
    private function topic(array $s): string
    {
        foreach ($s['tags'] as $tag) {
            if (str_starts_with($tag, '#')) {
                return mb_strtolower(substr($tag, 1));
            }
        }

        return mb_strtolower($s['tags'][0] ?? '');
    }

    private function isMain(array $s): bool
    {
        return (bool) array_filter($s['tags'], static fn(string $tag) => str_starts_with($tag, '#'));
    }

    /** @param list<array<string, mixed>> $stickers */
    private function place(array $stickers): void
    {
        $live = $this->scene->live();
        $center = $this->center([...$live, ...$stickers]);
        if (!$live) {
            if ($center) {
                $this->placeAround($center, array_filter($stickers, static fn(array $s) => $s['id'] !== $center['id']));
            } else {
                $this->placeGrid($this->topics($stickers));
            }

            return;
        }
        foreach ($this->topics($stickers) as $key => $group) {
            $topic = substr($key, 2);
            $all = $this->scene->live();
            $same = $topic === '' ? [] : array_filter(
                $all,
                fn(array $s) => $this->topic($s) === $topic && $s['id'] !== ($center['id'] ?? null),
            );
            if ($same) {
                $main = array_values(array_filter($same, $this->isMain(...)))[0] ?? null;
                if ($main) {
                    $this->placeNextTo($main, $group, $center ? $this->scene->get($center['id']) : null);
                } else {
                    $this->placeGroup($group, min(array_column($same, 'x')), $this->bottom($same) + self::GAP, $center ? 1 : self::COLUMNS);
                }
                continue;
            }
            if ($center && $this->scene->get($center['id'])) {
                $this->placeBeside($center, $group);
                continue;
            }
            $left = min(array_column($all, 'x'));
            // Topics go in rows; a full row is followed by a new one below everything
            $y = $this->shelfTop ?? min(array_column($all, 'y'));
            $x = ($this->shelfRight ?? max(array_map(static fn(array $s) => $s['x'] + $s['width'], $all))) + self::TOPIC_GAP;
            if ($x - $left > self::SHELF_WIDTH) {
                $x = $left;
                $y = $this->bottom($all) + self::TOPIC_GAP;
            }
            $block = $this->star($group);
            $this->putBlock($block, 1, $x, $y);
            $this->shelfRight = $x + $block['width'];
            $this->shelfTop = $y;
        }
    }

    /** @return array<string, list<array<string, mixed>>> stickers by topic, main ones first */
    private function topics(array $stickers): array
    {
        $topics = [];
        foreach ($stickers as $sticker) {
            $topics['t:' . $this->topic($sticker)][] = $sticker;
        }
        foreach ($topics as &$group) {
            usort($group, fn(array $a, array $b) => $this->isMain($b) <=> $this->isMain($a));
        }

        return $topics;
    }

    /**
     * The sticker all topics belong to: "#project" when main stickers of topics are tagged "project",
     * otherwise an ordinary sticker tagged with at least two topics and half of them all.
     * Keep in sync with findCenter() in frontend/src/utils/stickers.js.
     */
    private function center(array $stickers): ?array
    {
        $topics = [];
        $links = [];
        foreach (array_filter($stickers, $this->isMain(...)) as $main) {
            $topic = 't:' . $this->topic($main);
            $topics[$topic] = true;
            foreach ($main['tags'] as $tag) {
                $target = 't:' . mb_strtolower($tag);
                if ($target !== $topic) {
                    $links[$target][$topic] = true;
                }
            }
        }

        $best = null;
        $most = 0;
        foreach ($stickers as $s) {
            $count = $this->isMain($s) ? count($links['t:' . $this->topic($s)] ?? []) : 0;
            if ($count > $most) {
                [$best, $most] = [$s, $count];
            }
        }
        if ($best) {
            return $best;
        }

        foreach ($stickers as $s) {
            if ($this->isMain($s)) {
                continue;
            }
            $own = array_unique(array_map(static fn(string $tag) => 't:' . mb_strtolower($tag), $s['tags']));
            $count = count(array_filter($own, static fn(string $tag) => isset($topics[$tag])));
            if ($count < 2 || $count * 2 < count($topics) || $count < $most) {
                continue;
            }
            // Two equal candidates: neither is the center
            $best = $count > $most ? $s : null;
            $most = $count;
        }

        return $best;
    }

    /**
     * Mind map on an empty board: topics to the right and left of the center, main stickers on the inner side,
     * so that nothing covers the lines from the center.
     * Keep in sync with arrangeAround() in frontend/src/utils/stickers.js.
     */
    private function placeAround(array $center, array $stickers): void
    {
        $topics = $this->topics($stickers);
        $sides = [1 => [], -1 => []];
        $heights = [1 => 0, -1 => 0];
        foreach ($topics as $group) {
            $block = $this->block($group, $center);
            $side = $heights[1] <= $heights[-1] ? 1 : -1;
            $sides[$side][] = $block;
            $heights[$side] += $block['height'] + self::TOPIC_GAP;
        }
        $gap = max(self::CENTER_GAP, max($heights) / 8);
        $this->scene->put(['x' => 0, 'y' => 0, 'isDeleted' => false] + $center);
        foreach ($sides as $side => $blocks) {
            $y = ($center['height'] - $heights[$side] + self::TOPIC_GAP) / 2;
            foreach ($blocks as $block) {
                $this->putBlock($block, $side, $side > 0 ? $center['width'] + $gap : -$gap, $y);
                $y += $block['height'] + self::TOPIC_GAP;
            }
        }
    }

    /** A new topic on a board with a center: below the others on the shorter side. */
    private function placeBeside(array $center, array $group): void
    {
        $center = $this->scene->get($center['id']);
        $block = $this->block($group, $center);
        $all = $this->scene->live();
        $left = $center['x'];
        $right = $left + $center['width'];
        $onRight = array_filter(array_column($all, 'x'), static fn(int|float $x) => $x >= $right + self::CENTER_GAP);
        $onLeft = array_filter(
            array_map(static fn(array $s) => $s['x'] + $s['width'], $all),
            static fn(int|float $x) => $x <= $left - self::CENTER_GAP,
        );
        $edges = [
            1 => $onRight ? min($onRight) : $right + self::CENTER_GAP,
            -1 => $onLeft ? max($onLeft) : $left - self::CENTER_GAP,
        ];
        $best = null;
        foreach ($edges as $side => $edge) {
            $from = $side > 0 ? $edge : $edge - $block['width'];
            $column = array_filter($all, static fn(array $s) => $s['x'] < $from + $block['width'] && $s['x'] + $s['width'] > $from);
            $y = $column ? $this->bottom($column) + self::TOPIC_GAP : $center['y'] + ($center['height'] - $block['height']) / 2;
            if ($best === null || $y < $best[2]) {
                $best = [$side, $edge, $y];
            }
        }
        $this->putBlock($block, ...$best);
    }

    /** New stickers of a topic that is already on the board: beside its main sticker, away from the center. */
    private function placeNextTo(array $main, array $group, ?array $center): void
    {
        $sides = $center ? [$main['x'] >= $center['x'] ? 1 : -1] : [1, -1];
        foreach ($group as $s) {
            $best = null;
            foreach ($sides as $side) {
                $x = $side > 0 ? $main['x'] + $main['width'] + self::COLUMN_GAP : $main['x'] - self::COLUMN_GAP - $s['width'];
                $column = array_filter(
                    $this->scene->live(),
                    fn(array $o) => $this->topic($o) === $this->topic($main) && $o['x'] < $x + $s['width'] && $o['x'] + $o['width'] > $x,
                );
                $y = $column ? $this->bottom($column) + self::GAP : $main['y'];
                while (($obstacle = $this->obstacle($x, $y, $s['width'], $s['height'])) !== null) {
                    $y = $obstacle + self::GAP;
                }
                if ($best === null || $y < $best[1]) {
                    $best = [$x, $y];
                }
            }
            $this->scene->put(['x' => round($best[0]), 'y' => round($best[1]), 'isDeleted' => false] + $s);
        }
    }

    /**
     * One topic beside the center: main stickers in the inner column, ordinary ones in one column behind them.
     * A second column would hide its lines behind the first one.
     */
    private function block(array $group, array $center): array
    {
        $bare = static fn(array $s) => array_map(static fn(string $tag) => mb_strtolower(ltrim($tag, '#')), $s['tags']);
        $isLinked = array_filter($group, fn(array $s) => $this->isMain($s) || array_intersect($bare($s), $bare($center)));
        if (!$isLinked) {
            return $this->rows($group, 2);
        }

        return $this->stacks([
            array_filter($group, $this->isMain(...)),
            array_filter($group, fn(array $s) => !$this->isMain($s)),
        ]);
    }

    /** One topic without a center: the main sticker in the middle, ordinary ones on both sides. */
    private function star(array $group): array
    {
        $main = array_filter($group, $this->isMain(...));
        if (!$main) {
            return $this->rows($group, self::COLUMNS);
        }
        $ordinary = array_values(array_filter($group, fn(array $s) => !$this->isMain($s)));
        $half = (int) ceil(count($ordinary) / 2);

        return $this->stacks([array_slice($ordinary, $half), $main, array_slice($ordinary, 0, $half)]);
    }

    /**
     * Columns of stickers, each centered vertically.
     *
     * @return array{width: float, height: float, cells: list<array{0: array<string, mixed>, 1: float, 2: float}>}
     */
    private function stacks(array $stacks): array
    {
        $stacks = array_values(array_filter($stacks));
        $heights = array_map(static fn(array $stack) => array_sum(array_column($stack, 'height')) + self::GAP * (count($stack) - 1), $stacks);
        $height = max($heights);
        $cells = [];
        $x = 0;
        foreach ($stacks as $i => $stack) {
            $y = ($height - $heights[$i]) / 2;
            foreach ($stack as $s) {
                $cells[] = [$s, $x, $y];
                $y += $s['height'] + self::GAP;
            }
            $x += max(array_column($stack, 'width')) + self::COLUMN_GAP;
        }

        return ['width' => $x - self::COLUMN_GAP, 'height' => $height, 'cells' => $cells];
    }

    /** Stickers without a main one, row by row. */
    private function rows(array $group, int $columns): array
    {
        $cells = [];
        $width = $y = 0;
        foreach (array_chunk($group, $columns) as $row) {
            $x = 0;
            foreach ($row as $s) {
                $cells[] = [$s, $x, $y];
                $x += $s['width'] + self::GAP;
            }
            $width = max($width, $x - self::GAP);
            $y += max(array_column($row, 'height')) + self::GAP;
        }

        return ['width' => $width, 'height' => $y - self::GAP, 'cells' => $cells];
    }

    /** @param int $side 1: the block grows to the right of $edge, -1: to the left */
    private function putBlock(array $block, int $side, float $edge, float $y): void
    {
        foreach ($block['cells'] as [$s, $dx, $dy]) {
            $x = $side > 0 ? $edge + $dx : $edge - $dx - $s['width'];
            $this->scene->put(['x' => round($x), 'y' => round($y + $dy), 'isDeleted' => false] + $s);
        }
    }

    /**
     * Topics without a center on an empty board.
     * Keep in sync with arrange() in frontend/src/utils/stickers.js.
     *
     * @param array<string, list<array<string, mixed>>> $topics
     */
    private function placeGrid(array $topics): void
    {
        $columns = (int) ceil(sqrt(count($topics)));
        $blocks = array_map($this->star(...), array_values($topics));
        $widths = [];
        $heights = [];
        foreach ($blocks as $at => $block) {
            $column = $at % $columns;
            $line = intdiv($at, $columns);
            $widths[$column] = max($widths[$column] ?? 0, $block['width']);
            $heights[$line] = max($heights[$line] ?? 0, $block['height']);
        }
        foreach ($blocks as $at => $block) {
            $column = $at % $columns;
            $line = intdiv($at, $columns);
            $this->putBlock(
                $block,
                1,
                $column * self::TOPIC_GAP + array_sum(array_slice($widths, 0, $column)) + ($widths[$column] - $block['width']) / 2,
                $line * self::TOPIC_GAP + array_sum(array_slice($heights, 0, $line)) + ($heights[$line] - $block['height']) / 2,
            );
        }
    }

    /** @return float right edge of the group */
    private function placeGroup(array $group, float $x, float $y, int $columns = self::COLUMNS): float
    {
        $right = $x;
        foreach (array_chunk($group, $columns) as $row) {
            $width = array_sum(array_column($row, 'width')) + self::GAP * (count($row) - 1);
            $height = max(array_column($row, 'height'));
            while (($obstacle = $this->obstacle($x, $y, $width, $height)) !== null) {
                $y = $obstacle + self::GAP;
            }
            $left = $x;
            foreach ($row as $sticker) {
                $this->scene->put(['x' => $left, 'y' => $y, 'isDeleted' => false] + $sticker);
                $left += $sticker['width'] + self::GAP;
            }
            $right = max($right, $x + $width);
            $y += $height + self::GAP;
        }

        return $right;
    }

    /** Bottom edge of a sticker that overlaps the area, null if the area is free. */
    private function obstacle(float $x, float $y, float $width, float $height): ?float
    {
        foreach ($this->scene->live() as $s) {
            if ($s['x'] < $x + $width && $s['x'] + $s['width'] > $x && $s['y'] < $y + $height && $s['y'] + $s['height'] > $y) {
                return $s['y'] + $s['height'];
            }
        }

        return null;
    }

    private function bottom(array $stickers): float
    {
        return max(array_map(static fn(array $s) => $s['y'] + $s['height'], $stickers));
    }
}
