<?php

namespace App\Entity;

use App\Repository\DrawingRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * A board reachable only by its long access key: whoever has the key can view and edit it.
 *
 * Retention: 7 days after the last edit; boards edited on different days live 30 days,
 * then the board page asks keep/delete and the board is removed 7 days later without an answer.
 */
#[ORM\Entity(repositoryClass: DrawingRepository::class)]
#[ORM\Table(name: 'drawing')]
#[ORM\UniqueConstraint(name: 'uniq_drawing_access_key', columns: ['access_key'])]
#[ORM\UniqueConstraint(name: 'uniq_drawing_view_key', columns: ['view_key'])]
#[ORM\Index(name: 'idx_drawing_expires_at', columns: ['expires_at'])]
class Drawing
{
    public const KIND_DRAWING = 'drawing';
    public const KIND_STICKERS = 'stickers';
    /** Cards with ECharts options and Mermaid diagrams */
    public const KIND_CHART = 'chart';

    private const SHORT_DAYS = 7;
    private const LONG_DAYS = 30;
    private const ANSWER_DAYS = 7;

    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column]
    private ?int $id = null;

    // ascii_bin: keys are case-sensitive
    #[ORM\Column(length: 64, options: ['charset' => 'ascii', 'collation' => 'ascii_bin'])]
    private string $accessKey;

    /** Read-only key, created on the first request for a view link. Must never lead to accessKey. */
    #[ORM\Column(length: 64, nullable: true, options: ['charset' => 'ascii', 'collation' => 'ascii_bin'])]
    private ?string $viewKey = null;

    #[ORM\Column(length: 16, options: ['default' => self::KIND_DRAWING])]
    private string $kind;

    #[ORM\Column(length: 255)]
    private string $title;

    /** Excalidraw elements as a JSON list, deleted ones included (needed for merging). */
    #[ORM\Column(type: Types::TEXT, length: 4294967295)]
    private string $elements = '[]';

    /** Excalidraw binary files (pasted images) as a JSON object keyed by file id. */
    #[ORM\Column(type: Types::TEXT, length: 4294967295)]
    private string $files = '{}';

    #[ORM\Column]
    private int $revision = 1;

    /** Number of different days on which the board was edited. */
    #[ORM\Column]
    private int $activeDays = 1;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $createdAt;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $updatedAt;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $expiresAt;

    public function __construct(string $title, string $kind = self::KIND_DRAWING)
    {
        $this->kind = $kind;
        $this->accessKey = self::newKey();
        $this->createdAt = $this->updatedAt = new \DateTimeImmutable();
        $this->setTitle($title);
        $this->refreshExpiry();
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getAccessKey(): string
    {
        return $this->accessKey;
    }

    public function getViewKey(): ?string
    {
        return $this->viewKey;
    }

    public function ensureViewKey(): string
    {
        return $this->viewKey ??= self::newKey();
    }

    public function getKind(): string
    {
        return $this->kind;
    }

    public function isStickers(): bool
    {
        return $this->kind === self::KIND_STICKERS;
    }

    public function isChart(): bool
    {
        return $this->kind === self::KIND_CHART;
    }

    public function getTitle(): string
    {
        return $this->title;
    }

    public function setTitle(string $title): void
    {
        $title = trim($title);
        $this->title = $title === '' ? 'Untitled' : mb_substr($title, 0, 255);
    }

    /** @return list<array<string, mixed>> */
    public function getElements(): array
    {
        return json_decode($this->elements, true, 512, JSON_THROW_ON_ERROR);
    }

    /** @param array<array<string, mixed>> $elements */
    public function setElements(array $elements): void
    {
        $this->elements = self::encode(array_values($elements));
    }

    /** @return array<string, array<string, mixed>> */
    public function getFiles(): array
    {
        return json_decode($this->files, true, 512, JSON_THROW_ON_ERROR);
    }

    /** @param array<string, array<string, mixed>> $files */
    public function setFiles(array $files): void
    {
        $this->files = self::encode((object) $files);
    }

    public function getRevision(): int
    {
        return $this->revision;
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): \DateTimeImmutable
    {
        return $this->updatedAt;
    }

    public function getExpiresAt(): \DateTimeImmutable
    {
        return $this->expiresAt;
    }

    /** Call once per saved change. */
    public function markEdited(): void
    {
        $now = new \DateTimeImmutable();
        if ($now->format('Y-m-d') !== $this->updatedAt->format('Y-m-d')) {
            ++$this->activeDays;
        }
        $this->updatedAt = $now;
        ++$this->revision;
        $this->refreshExpiry();
    }

    /** The user answered "keep": another month before the next question. */
    public function keep(): void
    {
        $this->activeDays = max(2, $this->activeDays);
        $this->expiresAt = new \DateTimeImmutable(sprintf('+%d days', self::LONG_DAYS + self::ANSWER_DAYS));
    }

    /** True while the board page has to ask whether to keep or delete the board. */
    public function needsKeepAnswer(): bool
    {
        return $this->activeDays > 1
            && $this->expiresAt <= new \DateTimeImmutable(sprintf('+%d days', self::ANSWER_DAYS));
    }

    /** 32 random bytes, URL-safe, 43 characters */
    private static function newKey(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    private function refreshExpiry(): void
    {
        $days = $this->activeDays > 1 ? self::LONG_DAYS + self::ANSWER_DAYS : self::SHORT_DAYS;
        $this->expiresAt = $this->updatedAt->modify(sprintf('+%d days', $days));
    }

    private static function encode(array|object $value): string
    {
        // PRESERVE_ZERO_FRACTION keeps floats as floats on round trips
        return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    }
}
