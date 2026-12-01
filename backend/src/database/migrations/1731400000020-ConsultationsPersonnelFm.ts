import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Identité du personnel soignant ayant réalisé une consultation depuis un compte de service.
 * Table propre à Gemma FM (préfixe fm_) pour ne pas modifier la table `consultations` de Laravel.
 */
export class ConsultationsPersonnelFm1731400000020 implements MigrationInterface {
  name = 'ConsultationsPersonnelFm1731400000020';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS fm_consultations_personnel (
        consultation_id BIGINT UNSIGNED NOT NULL,
        matricule VARCHAR(50) NOT NULL,
        nom_prenoms VARCHAR(191) NOT NULL,
        contact VARCHAR(30) NOT NULL,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        PRIMARY KEY (consultation_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS fm_consultations_personnel');
  }
}
