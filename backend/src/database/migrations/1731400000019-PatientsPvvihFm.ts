import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ID PVVIH des patients suivis pour VIH/SIDA (dossier anonyme).
 * Table propre à Gemma FM (préfixe fm_) pour ne pas modifier la table `patients` de Laravel.
 */
export class PatientsPvvihFm1731400000019 implements MigrationInterface {
  name = 'PatientsPvvihFm1731400000019';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS fm_patients_pvvih (
        patient_id BIGINT UNSIGNED NOT NULL,
        id_pvvih VARCHAR(100) NOT NULL,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        PRIMARY KEY (patient_id),
        UNIQUE KEY fm_patients_pvvih_code_unique (id_pvvih)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS fm_patients_pvvih');
  }
}
