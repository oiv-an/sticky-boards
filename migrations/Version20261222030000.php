<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/** Apply on production by name with doctrine:migrations:execute, never with "migrate". */
final class Version20261222030000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add read-only board key';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE drawing ADD view_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL, ADD UNIQUE INDEX uniq_drawing_view_key (view_key)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE drawing DROP INDEX uniq_drawing_view_key, DROP view_key');
    }

    public function isTransactional(): bool
    {
        return false;
    }
}
