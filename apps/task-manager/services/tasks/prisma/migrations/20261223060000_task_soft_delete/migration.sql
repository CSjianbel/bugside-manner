-- AlterTable
ALTER TABLE `Task` ADD COLUMN `deletedAt` DATETIME(3) NULL,
    ADD COLUMN `deletedById` CHAR(36) NULL;
