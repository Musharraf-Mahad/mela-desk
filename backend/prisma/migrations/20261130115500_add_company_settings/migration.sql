-- CreateTable
CREATE TABLE `company_settings` (
    `id` INTEGER NOT NULL DEFAULT 1,
    `company_name` VARCHAR(120) NOT NULL DEFAULT 'MelaDesk',
    `address` VARCHAR(255) NULL DEFAULT 'Dire Dawa, Sabian',
    `contact_email` VARCHAR(255) NULL,
    `contact_phone` VARCHAR(50) NULL,
    `logo_filename` VARCHAR(255) NULL,
    `logo_mime_type` VARCHAR(100) NULL,
    `logo_storage_path` VARCHAR(500) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
