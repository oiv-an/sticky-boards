<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/** Apply on production by name with doctrine:migrations:execute, never with "migrate". */
final class Version20261222020000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add board kind: drawing (Excalidraw) or stickers';
    }

    public function up(Schema $schema): void
    {
        $this->addSql("ALTER TABLE drawing ADD kind VARCHAR(16) DEFAULT 'drawing' NOT NULL");
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE drawing DROP kind');
    }

    public function isTransactional(): bool
    {
        return false;
    }
}
