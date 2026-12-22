<?php

namespace App\Repository;

use App\Entity\Drawing;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\DBAL\LockMode;
use Doctrine\DBAL\Types\Types;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<Drawing>
 */
class DrawingRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, Drawing::class);
    }

    public function findByKey(string $key): ?Drawing
    {
        $drawing = $this->findOneBy(['accessKey' => $key]);

        return $drawing && $drawing->getExpiresAt() > new \DateTimeImmutable() ? $drawing : null;
    }

    public function findByViewKey(string $key): ?Drawing
    {
        $drawing = $this->findOneBy(['viewKey' => $key]);

        return $drawing && $drawing->getExpiresAt() > new \DateTimeImmutable() ? $drawing : null;
    }

    /** Cheap revision lookup for browser polling: does not load the board content. */
    public function findRevision(string $key, bool $viewKey = false): ?int
    {
        $revision = $this->getEntityManager()->getConnection()->fetchOne(
            sprintf('SELECT revision FROM drawing WHERE %s = ? AND expires_at > ?', $viewKey ? 'view_key' : 'access_key'),
            [$key, new \DateTimeImmutable()],
            [Types::STRING, Types::DATETIME_IMMUTABLE],
        );

        return $revision === false ? null : (int) $revision;
    }

    /**
     * Runs $change on the row-locked board, so simultaneous edits by the browser
     * and the agent are applied one after another. Returns null if there is no such board.
     *
     * @template T
     * @param callable(Drawing): T $change
     * @return T|null
     */
    public function change(string $key, callable $change): mixed
    {
        return $this->getEntityManager()->wrapInTransaction(function () use ($key, $change) {
            $drawing = $this->findByKey($key);
            if (!$drawing) {
                return null;
            }
            // Re-reads the row under the lock: the copy loaded above may already be stale
            $this->getEntityManager()->refresh($drawing, LockMode::PESSIMISTIC_WRITE);

            return $change($drawing);
        });
    }

    public function deleteExpired(): int
    {
        return $this->getEntityManager()->getConnection()->executeStatement(
            'DELETE FROM drawing WHERE expires_at <= ?',
            [new \DateTimeImmutable()],
            [Types::DATETIME_IMMUTABLE],
        );
    }
}
