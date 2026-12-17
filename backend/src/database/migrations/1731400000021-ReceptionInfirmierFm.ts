import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Permet aux infirmier·ères de recevoir et prendre en charge les télé-expertises
 * (fm_references) et téléconsultations diffusées (fm_teleconsultations_diffusees)
 * adressées à leur service, de la même manière que les médecins.
 * Tables Gemma FM uniquement (« fm_ ») : ne touche à aucune table Laravel.
 */
export class ReceptionInfirmierFm1731400000021 implements MigrationInterface {
  name = 'ReceptionInfirmierFm1731400000021';

  private async ajouter(q: QueryRunner, table: string, colonne: string, ddl: string) {
    const [existe] = await q.query(
      'SELECT 1 AS ok FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1',
      [table, colonne],
    );
    if (!existe) await q.query(`ALTER TABLE ${table} ${ddl}`);
  }

  public async up(q: QueryRunner): Promise<void> {
    await this.ajouter(
      q,
      'fm_references',
      'infirmier_destination_id',
      'ADD COLUMN infirmier_destination_id BIGINT UNSIGNED NULL AFTER doctor_destination_id, ADD KEY fm_references_infirmier_dest_index (infirmier_destination_id)',
    );
    await this.ajouter(
      q,
      'fm_teleconsultations_diffusees',
      'pris_par_infirmier',
      'ADD COLUMN pris_par_infirmier BIGINT UNSIGNED NULL AFTER pris_par',
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE fm_teleconsultations_diffusees DROP COLUMN pris_par_infirmier');
    await q.query('ALTER TABLE fm_references DROP INDEX fm_references_infirmier_dest_index, DROP COLUMN infirmier_destination_id');
  }
}
