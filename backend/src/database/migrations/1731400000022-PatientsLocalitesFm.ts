import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Localités saisies librement pour un patient lorsque la ville ne figure pas dans la table `sub_prefectures` :
 *  - `lieu_naissance_libre` : lieu de naissance saisi librement
 *  - `residence_libre` : résidence actuelle saisie librement
 */
export class PatientsLocalitesFm1731400000022 implements MigrationInterface {
  name = 'PatientsLocalitesFm1731400000022';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS fm_patients_localites (
        patient_id BIGINT UNSIGNED NOT NULL,
        lieu_naissance_libre VARCHAR(191) NULL,
        residence_libre VARCHAR(191) NULL,
        created_at TIMESTAMP NULL,
        updated_at TIMESTAMP NULL,
        PRIMARY KEY (patient_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS fm_patients_localites');
  }
}
