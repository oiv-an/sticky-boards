<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261222010000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Create the drawing table (boards accessed by key)';
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            CREATE TABLE drawing (
                id INT AUTO_INCREMENT NOT NULL,
                access_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                title VARCHAR(255) NOT NULL,
                elements LONGTEXT NOT NULL,
                files LONGTEXT NOT NULL,
                revision INT NOT NULL,
                active_days INT NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL,
                expires_at DATETIME NOT NULL,
                UNIQUE INDEX uniq_drawing_access_key (access_key),
                INDEX idx_drawing_expires_at (expires_at),
                PRIMARY KEY (id)
            ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE = InnoDB
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE drawing');
    }

    public function isTransactional(): bool
    {
        // MySQL commits DDL implicitly
        return false;
    }
}
