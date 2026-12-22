<?php

namespace App\Service;

/**
 * Applies the agent's chart specs to a Scene of a chart board.
 *
 * A card is stored as {type: "chart", format, title, source}: `source` is the text the user edits
 * in the browser, pretty-printed option JSON for ECharts, diagram text for Mermaid and
 * JavaScript for Three.js and p5.js (the page runs it in a sandboxed frame, never the server).
 */
final class ChartEditor
{
    public const ECHARTS = 'echarts';
    public const MERMAID = 'mermaid';
    public const THREE = 'three';
    public const P5 = 'p5';
    public const FORMATS = [self::ECHARTS, self::MERMAID, self::THREE, self::P5];
    private const CODE_NAMES = [self::MERMAID => 'the Mermaid diagram text', self::THREE => 'the Three.js code', self::P5 => 'the p5.js sketch'];
    public const MAX_SOURCE_BYTES = 200_000;

    private const WIDTH = 640;
    private const HEIGHT = 420;
    /** Everything else in a spec is a typo the agent must hear about */
    private const FIELDS = ['id', 'type', 'title', 'option', 'code', 'width', 'height'];
    /** Series types of ECharts 6. The library skips an unknown type without an error and the card stays empty; recheck after an ECharts update */
    private const SERIES_TYPES = [
        'line',
        'bar',
        'pie',
        'scatter',
        'effectScatter',
        'radar',
        'tree',
        'treemap',
        'sunburst',
        'boxplot',
        'candlestick',
        'heatmap',
        'map',
        'parallel',
        'lines',
        'graph',
        'sankey',
        'funnel',
        'gauge',
        'pictorialBar',
        'themeRiver',
        'chord',
        'custom',
    ];
    /** Option keys whose empty value really is a list; any other empty array was an object, see encodeOption() */
    private const LIST_KEYS = ['data', 'series', 'color', 'links', 'edges', 'nodes', 'categories', 'children', 'source', 'dimensions', 'indicator', 'pieces', 'elements'];

    public function __construct(private readonly Scene $scene) {}

    /** @param list<array<string, mixed>> $specs */
    public function add(array $specs): void
    {
        $seen = [];
        $indexes = $this->scene->reserveIndexes(count($specs));
        foreach ($specs as $spec) {
            $id = $spec['id'] ?? bin2hex(random_bytes(6));
            if (!is_string($id) || !preg_match('/^[\w-]{1,60}$/', $id)) {
                throw new \InvalidArgumentException('id: use 1-60 characters A-Z a-z 0-9 _ -');
            }
            if (isset($seen['id:' . $id]) || $this->scene->get($id)) {
                throw new \InvalidArgumentException(sprintf('id "%s" already exists on this board, use update_charts', $id));
            }
            $seen['id:' . $id] = true;

            $format = $spec['type'] ?? null;
            if (!in_array($format, self::FORMATS, true)) {
                throw new \InvalidArgumentException(sprintf('Chart "%s": type must be one of %s', $id, implode(', ', self::FORMATS)));
            }
            if (!isset($spec[$format === self::ECHARTS ? 'option' : 'code'])) {
                throw new \InvalidArgumentException(sprintf(
                    'Chart "%s" needs %s',
                    $id,
                    $format === self::ECHARTS ? '`option`: the ECharts option object' : '`code`: ' . self::CODE_NAMES[$format],
                ));
            }

            $this->scene->put($this->apply([
                'id' => $id,
                'type' => 'chart',
                'format' => $format,
                'title' => '',
                'source' => '',
                'x' => 0,
                'y' => 0,
                'width' => self::WIDTH,
                'height' => self::HEIGHT,
                'isDeleted' => false,
                'index' => array_shift($indexes),
            ], $spec));
        }
    }

    /** @param array<string, mixed> $patch */
    public function update(string $id, array $patch): void
    {
        $chart = $this->scene->get($id) ?? throw new \InvalidArgumentException(sprintf('No chart with id "%s"', $id));
        if (isset($patch['type']) && $patch['type'] !== $chart['format']) {
            throw new \InvalidArgumentException(sprintf('Chart "%s" is %s: the type cannot be changed, delete it and add a new one', $id, $chart['format']));
        }
        $this->scene->put($this->apply($chart, $patch));
    }

    private function apply(array $c, array $patch): array
    {
        $id = $c['id'];
        $unknown = array_diff(array_keys($patch), self::FIELDS);
        if ($unknown) {
            throw new \InvalidArgumentException(sprintf(
                'Chart "%s": unknown field "%s". A chart takes only: %s',
                $id,
                implode('", "', $unknown),
                implode(', ', self::FIELDS),
            ));
        }
        foreach (['width' => [240, 2400], 'height' => [160, 1600]] as $field => [$min, $max]) {
            if (!isset($patch[$field])) {
                continue;
            }
            $value = $patch[$field];
            if ((!is_int($value) && !is_float($value)) || $value < $min || $value > $max) {
                throw new \InvalidArgumentException(sprintf('%s must be a number from %d to %d', $field, $min, $max));
            }
            $c[$field] = $value;
        }
        if (isset($patch['title'])) {
            if (!is_string($patch['title'])) {
                throw new \InvalidArgumentException('title must be a string');
            }
            $c['title'] = mb_substr(trim($patch['title']), 0, 255);
        }

        $echarts = $c['format'] === self::ECHARTS;
        if (isset($patch[$echarts ? 'code' : 'option'])) {
            throw new \InvalidArgumentException(sprintf(
                'Chart "%s" is %s: pass %s',
                $id,
                $c['format'],
                $echarts ? '`option`, not `code`' : '`code`, not `option`',
            ));
        }
        if ($echarts && isset($patch['option'])) {
            $c['source'] = $this->encodeOption($id, $patch['option']);
        }
        if (!$echarts && isset($patch['code'])) {
            if (!is_string($patch['code']) || trim($patch['code']) === '') {
                throw new \InvalidArgumentException(sprintf('Chart "%s": code must be a non-empty string with %s', $id, self::CODE_NAMES[$c['format']]));
            }
            $c['source'] = str_replace("\r\n", "\n", trim($patch['code']));
        }
        if (strlen($c['source']) > self::MAX_SOURCE_BYTES) {
            throw new \InvalidArgumentException(sprintf('Chart "%s" is too large: at most %d bytes', $id, self::MAX_SOURCE_BYTES));
        }

        return $c;
    }

    private function encodeOption(string $id, mixed $option): string
    {
        // Some clients send the object as a JSON string
        if (is_string($option)) {
            $option = json_decode($option, true);
        }
        if (!is_array($option) || !$option || array_is_list($option)) {
            throw new \InvalidArgumentException(sprintf('Chart "%s": option must be a non-empty ECharts option object', $id));
        }

        // Timeline options keep the series definitions in baseOption
        $root = is_array($option['baseOption'] ?? null) ? $option['baseOption'] : $option;
        $series = is_array($root['series'] ?? null) ? $root['series'] : [];
        foreach (array_is_list($series) ? $series : [$series] as $one) {
            $type = is_array($one) ? $one['type'] ?? null : null;
            if (is_array($one) && !in_array($type, self::SERIES_TYPES, true)) {
                throw new \InvalidArgumentException(sprintf(
                    'Chart "%s": %s. ECharts series types: %s',
                    $id,
                    is_string($type) ? sprintf('unknown series type "%s"', $type) : 'every series needs a `type`',
                    implode(', ', self::SERIES_TYPES),
                ));
            }
        }

        return json_encode(
            $this->restoreObjects($option),
            JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION,
        );
    }

    /**
     * The request is decoded into PHP arrays, where {} and [] are the same empty array.
     * ECharts reads `tooltip: []` as "no tooltip", so empty values go back to {} except under keys that hold lists.
     */
    private function restoreObjects(array $value): array
    {
        foreach ($value as $key => $item) {
            if (!is_array($item)) {
                continue;
            }
            $value[$key] = $item
                ? $this->restoreObjects($item)
                : (is_int($key) || in_array($key, self::LIST_KEYS, true) ? [] : new \stdClass());
        }

        return $value;
    }
}
