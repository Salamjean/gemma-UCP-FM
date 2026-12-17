import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ajouterDocuments, lireDocument } from '../../../common/documents-prives';
import { laravelNow } from '../../../common/laravel';
import { type IdentitePersonnelSaisie, verifierIdentiteConsultant } from '../../../common/verification-personnel';
import { CompleterPrescriptionsDto, ModifierBilanDto, VerifierPersonnelDto } from './dto/completer-prescriptions.dto';

type Ligne = Record<string, unknown>;
const nom = (n: unknown, p: unknown) => `${(n as string) ?? ''} ${(p as string) ?? ''}`.trim() || null;
const texte = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));
/** Date SQL ("AAAA-MM-JJ HH:MM:SS" texte ou Date) → ISO, heure telle qu'enregistrée */
const iso = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/.exec(String(v));
  return m ? `${m[1]}T${m[2] ?? '00:00:00'}Z`.replace(/T(\d{2}:\d{2})Z$/, 'T$1:00Z') : null;
};

const DELAI_MODIFICATION_MS = 24 * 60 * 60 * 1000;

/** Une consultation dans le dossier médical reste modifiable tant qu'elle n'a pas dépassé 24 h */
const estModifiable = (dateCreation: unknown): boolean => {
  const s = iso(dateCreation);
  if (!s) return false;
  const t = Date.parse(s);
  return !Number.isNaN(t) && Date.now() - t <= DELAI_MODIFICATION_MS;
};

const verifierDelai24h = (dateCreation: unknown) => {
  if (!estModifiable(dateCreation)) {
    throw new ForbiddenException('Cette consultation date de plus de 24 heures et ne peut plus être modifiée.');
  }
};

/**
 * INFIRMIER > DOSSIER MÉDICAL D'UN PATIENT (page dédiée)
 * Repris de Laravel : Hospital\PatientController@dossierMedical + partials/patient_interventions_table.blade.php
 *   - en-tête : identité, âge, profession, téléphone, résidence ;
 *   - historique de TOUTES ses consultations, dans tous les établissements (comme Laravel) :
 *     hôpital, service, présentiel / en ligne, motif, diagnostic, intervenants, statut, issue,
 *     constantes, examen physique, ordonnances (médicaments), documents, antécédents du registre.
 * Lecture seule.
 */
@Injectable()
export class InfirmierDossierService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** Agent connecté : infirmier·ère ou médecin (même dossier, en lecture seule) */
  private async agent(userId: number, role: 'infirmier' | 'doctor') {
    const table = role === 'doctor' ? 'doctors' : 'infirmiers';
    const [a] = await this.db.query(`SELECT id, matricule FROM ${table} WHERE user_id = ? LIMIT 1`, [userId]);
    if (!a) throw new NotFoundException(role === 'doctor' ? 'Profil médecin introuvable.' : 'Profil infirmier introuvable.');
    return { id: Number(a.id), role, compteService: String(a.matricule ?? '').startsWith('SRV') };
  }

  async dossier(userId: number, patientId: number, role: 'infirmier' | 'doctor' = 'infirmier') {
    const ag = await this.agent(userId, role);

    const [p] = await this.db.query(
      `SELECT p.*, u.name, u.prenom, u.email,
              COALESCE(sa.name, fpl.residence_libre) AS residence,
              COALESCE(sn.name, fpl.lieu_naissance_libre) AS lieu_naissance
         FROM patients p
         JOIN users u ON u.id = p.user_id
         LEFT JOIN fm_patients_localites fpl ON fpl.patient_id = p.id
         LEFT JOIN sub_prefectures sa ON sa.id = p.residence_actuelle_id
         LEFT JOIN sub_prefectures sn ON sn.id = p.lieu_de_naissance_id
        WHERE p.id = ? AND p.deleted_at IS NULL LIMIT 1`,
      [patientId],
    );
    if (!p) throw new NotFoundException('Patient introuvable.');

    const consultations: Ligne[] = await this.db.query(
      `SELECT c.*,
              COALESCE(h.label, 'Hôpital') AS hopital,
              ps.libelle AS prestation, s.libelle AS service,
              du.name AS medecin_nom, du.prenom AS medecin_prenom,
              iu.name AS infirmier_nom, iu.prenom AS infirmier_prenom,
              a.motif_consultation AS motif_admission,
              r.issue_consultation, r.issue_consultation_justification,
              rc.motif_consultation AS motif_registre, rc.diagnostic_retenu, rc.examen_physique,
              rc.ta AS r_ta, rc.temperature AS r_temperature, rc.poids AS r_poids, rc.pouls AS r_pouls,
              rc.saturation_oxygene AS r_sat, rc.glycemie_a_jeun AS r_gly, rc.taille AS r_taille, rc.imc AS r_imc,
              rc.hta, rc.alcool, rc.tabac, rc.drepanocytaire, rc.traitement_medicamenteux_anterieur,
              (SELECT COUNT(*) FROM bulletin_examens b WHERE b.consultation_id = c.id) AS nb_examens,
              (SELECT COUNT(*) FROM arret_travails t WHERE t.consultation_id = c.id) AS nb_arrets,
              (SELECT COUNT(*) FROM hospitalisations ho WHERE ho.consultation_id = c.id AND ho.deleted_at IS NULL) AS nb_hosp
         FROM consultations c
         LEFT JOIN hospitals h ON h.id = c.hospital_id
         LEFT JOIN prestation_hospitals ph ON ph.id = c.prestation_hospital_id
         LEFT JOIN prestation_services ps ON ps.id = ph.prestation_service_id
         LEFT JOIN service_hospitals sh ON sh.id = ph.service_hospital_id
         LEFT JOIN services s ON s.id = sh.service_id
         LEFT JOIN doctors d ON d.id = c.doctor_id
         LEFT JOIN users du ON du.id = d.user_id
         LEFT JOIN infirmiers i ON i.id = c.infirmier_id
         LEFT JOIN users iu ON iu.id = i.user_id
         LEFT JOIN admissions a ON a.id = c.admission_id
         LEFT JOIN registres r ON r.id = (SELECT MAX(id) FROM registres WHERE consultation_id = c.id)
         LEFT JOIN registre_consultation_curatives rc ON rc.id = (SELECT MAX(id) FROM registre_consultation_curatives WHERE registre_id = r.id)
        WHERE c.patient_id = ? AND c.deleted_at IS NULL
        ORDER BY c.created_at DESC, c.id DESC`,
      [patientId],
    );

    // Ordonnances et médicaments de toutes ces consultations
    const ids = consultations.map((c) => Number(c.id));
    const ordonnances: Ligne[] = ids.length
      ? await this.db.query(
          `SELECT o.id, o.consultation_id, o.type, o.reference,
                  pr.dosage, pr.quantity, pr.duration, dr.name AS medicament
             FROM ordonnances o
             LEFT JOIN prescriptions pr ON pr.ordonnance_id = o.id
             LEFT JOIN drugs dr ON dr.id = pr.drug_id
            WHERE o.consultation_id IN (?) AND o.deleted_at IS NULL
            ORDER BY o.id, pr.id`,
          [ids],
        )
      : [];
    const fichiersComptes: Ligne[] = ids.length
      ? await this.db.query(
          `SELECT consultation_id, COUNT(*) AS n FROM fm_documents_references WHERE consultation_id IN (?) GROUP BY consultation_id`,
          [ids],
        )
      : [];
    const nbFichiersParCons = new Map(fichiersComptes.map((r) => [Number(r.consultation_id), Number(r.n)]));

    return {
      compteService: ag.compteService,
      patient: {
        id: Number(p.id),
        code: p.code_patient,
        nom: nom(p.name, p.prenom) ?? '—',
        genre: texte(p.gender),
        dateNaissance: texte(p.birth_date),
        lieuNaissance: texte(p.lieu_naissance),
        profession: texte(p.profession),
        telephone: texte(p.telephone),
        email: texte(p.email),
        residence: texte(p.residence),
        numCmu: texte(p.num_cmu),
        groupeSanguin: texte(p.group_sanguin),
        allergies: texte(p.type_allergie_medicamenteuse),
        imgUrl: texte(p.img_url),
      },
      interventions: consultations.map((c) => {
        const ords = new Map<number, { type: string; reference: string | null; medicaments: { nom: string; posologie: string | null; quantite: string | null; duree: string | null }[] }>();
        for (const o of ordonnances.filter((x) => Number(x.consultation_id) === Number(c.id))) {
          const id = Number(o.id);
          if (!ords.has(id)) ords.set(id, { type: String(o.type ?? ''), reference: texte(o.reference), medicaments: [] });
          if (o.medicament) {
            ords.get(id)!.medicaments.push({ nom: String(o.medicament), posologie: texte(o.dosage), quantite: texte(o.quantity), duree: texte(o.duration) });
          }
        }
        const issue = texte(c.issue_consultation);
        const terminee =
          Number(c.status) === 1 ||
          ['completed', 'ended', 'complete'].includes(String(c.call_status)) ||
          (issue !== null && issue !== 'En cours') ||
          !!c.issue_consultation_justification ||
          ords.size > 0 ||
          Number(c.nb_examens) > 0 ||
          Number(c.nb_arrets) > 0 ||
          Number(c.nb_hosp) > 0;
        const val = (a: unknown, b: unknown) => texte(a) ?? texte(b);
        return {
          id: Number(c.id),
          code: texte(c.code_consultation) ?? `CONS-${c.id}`,
          date: c.created_at,
          hopital: String(c.hopital),
          service: texte(c.prestation) ?? texte(c.service) ?? 'Consultation générale',
          enLigne: !!c.call_channel,
          motif: texte(c.motif_consultation) ?? texte(c.motif_admission) ?? texte(c.motif_registre) ?? 'Non renseigné',
          diagnostic: texte(c.diagnostic_retenu),
          examenPhysique: texte(c.examen_physique),
          medecin: nom(c.medecin_nom, c.medecin_prenom),
          infirmier: nom(c.infirmier_nom, c.infirmier_prenom),
          terminee,
          modifiable: estModifiable(c.created_at),
          issue: issue && issue !== 'En cours' ? issue : null,
          constantes: {
            tension: val(c.tension_arterielle, c.r_ta),
            temperature: val(c.temperature, c.r_temperature),
            poids: val(c.poids, c.r_poids),
            pouls: val(c.pouls, c.r_pouls),
            saturation: val(c.saturation_oxygene, c.r_sat),
            glycemie: val(c.gly_a_jeun, c.r_gly),
            taille: val(c.taille, c.r_taille),
            imc: val(c.imc, c.r_imc),
          },
          ordonnances: [...ords.values()],
          documents: {
            examen: Number(c.nb_examens) > 0,
            arret: Number(c.nb_arrets) > 0,
            hospitalisation: Number(c.nb_hosp) > 0,
            nbFichiers: nbFichiersParCons.get(Number(c.id)) ?? 0,
          },
          antecedents:
            c.hta !== null || c.alcool !== null || c.tabac !== null || c.drepanocytaire !== null || c.traitement_medicamenteux_anterieur
              ? {
                  hta: texte(c.hta),
                  alcool: texte(c.alcool),
                  tabac: texte(c.tabac),
                  drepanocytose: texte(c.drepanocytaire),
                  traitementsAnterieurs: texte(c.traitement_medicamenteux_anterieur),
                }
              : null,
        };
      }),
    };
  }

  /**
   * PARCOURS D'UNE INTERVENTION, du début à la fin
   * Repris de Laravel : Hospital\PatientController@parcoursIntervention + parcours_intervention.blade.php
   * (équipe, constantes, examen & diagnostic, prescriptions, issue, registre) + une frise chronologique datée.
   */
  async parcours(userId: number, patientId: number, consultationId: number, role: 'infirmier' | 'doctor' = 'infirmier') {
    const agent = await this.agent(userId, role);

    const [c] = await this.db.query(
      `SELECT c.*,
              COALESCE(h.label, 'Hôpital') AS hopital,
              ps.libelle AS prestation, s.libelle AS service,
              pu.name AS patient_nom, pu.prenom AS patient_prenom, p.code_patient, p.gender, p.birth_date, p.img_url,
              du.name AS medecin_nom, du.prenom AS medecin_prenom,
              iu.name AS infirmier_nom, iu.prenom AS infirmier_prenom,
              cu.name AS caissiere_nom, cu.prenom AS caissiere_prenom,
              su.name AS secretaire_nom, su.prenom AS secretaire_prenom,
              a.code_admission, a.date_admission, a.created_at AS admission_creee, a.mode_entree, a.type_admission,
              a.motif_consultation AS motif_admission, a.montant AS admission_montant, a.statut_paiement,
              r.code AS registre_code, r.type_consultation, r.created_at AS registre_cree,
              r.issue_consultation, r.issue_consultation_justification,
              rc.motif_consultation AS motif_registre, rc.diagnostic_retenu, rc.examen_physique,
              rc.ta AS r_ta, rc.temperature AS r_temperature, rc.poids AS r_poids, rc.pouls AS r_pouls,
              rc.saturation_oxygene AS r_sat, rc.glycemie_a_jeun AS r_gly, rc.taille AS r_taille, rc.imc AS r_imc,
              rc.hta, rc.alcool, rc.tabac, rc.drepanocytaire, rc.traitement_medicamenteux_anterieur
         FROM consultations c
         JOIN patients p ON p.id = c.patient_id
         JOIN users pu ON pu.id = p.user_id
         LEFT JOIN hospitals h ON h.id = c.hospital_id
         LEFT JOIN prestation_hospitals ph ON ph.id = c.prestation_hospital_id
         LEFT JOIN prestation_services ps ON ps.id = ph.prestation_service_id
         LEFT JOIN service_hospitals sh ON sh.id = ph.service_hospital_id
         LEFT JOIN services s ON s.id = sh.service_id
         LEFT JOIN doctors d ON d.id = c.doctor_id
         LEFT JOIN users du ON du.id = d.user_id
         LEFT JOIN infirmiers i ON i.id = c.infirmier_id
         LEFT JOIN users iu ON iu.id = i.user_id
         LEFT JOIN admissions a ON a.id = c.admission_id
         LEFT JOIN caissieres ca ON ca.id = a.caissiere_id
         LEFT JOIN users cu ON cu.id = ca.user_id
         LEFT JOIN secretaires se ON se.id = a.secretaire_id
         LEFT JOIN users su ON su.id = se.user_id
         LEFT JOIN registres r ON r.id = (SELECT MAX(id) FROM registres WHERE consultation_id = c.id)
         LEFT JOIN registre_consultation_curatives rc ON rc.id = (SELECT MAX(id) FROM registre_consultation_curatives WHERE registre_id = r.id)
        WHERE c.id = ? AND c.patient_id = ? AND c.deleted_at IS NULL
        LIMIT 1`,
      [consultationId, patientId],
    );
    if (!c) throw new NotFoundException('Intervention introuvable.');

    const [ordonnances, examens, arrets, hospitalisations, refLiees]: Ligne[][] = await Promise.all([
      this.db.query(
        `SELECT o.id, o.type, o.reference, o.created_at, pr.dosage, pr.quantity, pr.duration, dr.name AS medicament
           FROM ordonnances o
           LEFT JOIN prescriptions pr ON pr.ordonnance_id = o.id
           LEFT JOIN drugs dr ON dr.id = pr.drug_id
          WHERE o.consultation_id = ? AND o.deleted_at IS NULL
          ORDER BY o.id, pr.id`,
        [consultationId],
      ),
      this.db.query('SELECT code_bulletin, created_at FROM bulletin_examens WHERE consultation_id = ? ORDER BY id', [consultationId]),
      this.db.query('SELECT code, date_debut, date_fin, nb_jour, created_at FROM arret_travails WHERE consultation_id = ? ORDER BY id', [consultationId]),
      this.db.query(
        `SELECT code, date, end_date, number_days, motif, diagnostic, remark, mot_sortie, type, status, created_at
           FROM hospitalisations WHERE consultation_id = ? AND deleted_at IS NULL ORDER BY id`,
        [consultationId],
      ),
      this.db.query(
        `SELECT consultation_origine_id, consultation_destination_id
           FROM fm_references
          WHERE consultation_origine_id = ? OR consultation_destination_id = ?`,
        [consultationId, consultationId],
      ),
    ]);

    const idsDocs = new Set<number>([consultationId]);
    for (const r of refLiees) {
      if (r.consultation_origine_id) idsDocs.add(Number(r.consultation_origine_id));
      if (r.consultation_destination_id) idsDocs.add(Number(r.consultation_destination_id));
    }
    const fichiersBruts: Ligne[] = await this.db.query(
      `SELECT id, consultation_id, nature, libelle, nom_original, type, taille, created_at
         FROM fm_documents_references
        WHERE consultation_id IN (?)
        ORDER BY FIELD(nature, 'demande', 'resultat'), numero, created_at`,
      [[...idsDocs]],
    );

    const ords = new Map<number, { type: string; reference: string | null; date: unknown; medicaments: { nom: string; posologie: string | null; quantite: string | null; duree: string | null }[] }>();
    for (const o of ordonnances) {
      const id = Number(o.id);
      if (!ords.has(id)) ords.set(id, { type: String(o.type ?? ''), reference: texte(o.reference), date: o.created_at, medicaments: [] });
      if (o.medicament) ords.get(id)!.medicaments.push({ nom: String(o.medicament), posologie: texte(o.dosage), quantite: texte(o.quantity), duree: texte(o.duration) });
    }

    const val = (a: unknown, b: unknown) => texte(a) ?? texte(b);
    // Laravel déduit aussi « en ligne » d'une absence d'admission ; ici il n'y a pas de caisse
    // (l'infirmier crée la consultation sans admission), on ne retient donc que le canal d'appel.
    const enLigne = !!c.call_channel;
    const medecin = nom(c.medecin_nom, c.medecin_prenom);
    const infirmier = nom(c.infirmier_nom, c.infirmier_prenom);
    const constantes = {
      poids: val(c.poids, c.r_poids),
      taille: val(c.taille, c.r_taille),
      imc: val(c.imc, c.r_imc),
      temperature: val(c.temperature, c.r_temperature),
      tension: val(c.tension_arterielle, c.r_ta),
      pouls: val(c.pouls, c.r_pouls),
      saturation: val(c.saturation_oxygene, c.r_sat),
      glycemie: val(c.gly_a_jeun, c.r_gly),
    };
    const constantesPrises = Object.values(constantes).some((v) => v !== null);
    const hosp = hospitalisations[0];
    const issueBrute = texte(c.issue_consultation);
    const issue = issueBrute && issueBrute !== 'En cours' ? issueBrute : null;
    const terminee =
      Number(c.status) === 1 || ['completed', 'ended', 'complete'].includes(String(c.call_status)) ||
      issue !== null || !!c.issue_consultation_justification ||
      ords.size > 0 || examens.length > 0 || arrets.length > 0 || hospitalisations.length > 0;

    // Frise chronologique : chaque étape, datée quand la base le permet
    type Etape = { cle: string; titre: string; detail: string | null; date: string | null; faite: boolean };
    const etapes: Etape[] = [];
    if (c.admission_id) {
      etapes.push({
        cle: 'admission',
        titre: 'Admission',
        detail: [texte(c.code_admission), texte(c.type_admission), texte(c.mode_entree)].filter(Boolean).join(' · ') || null,
        date: iso(c.date_admission) ?? iso(c.admission_creee),
        faite: true,
      });
    }
    etapes.push({
      cle: 'ouverture',
      titre: enLigne ? 'Demande de consultation en ligne' : 'Ouverture de la consultation',
      detail: [texte(c.prestation) ?? texte(c.service), texte(c.motif_consultation) ?? texte(c.motif_admission)].filter(Boolean).join(' · ') || null,
      date: iso(c.created_at),
      faite: true,
    });
    if (!enLigne || constantesPrises) {
      etapes.push({
        cle: 'constantes',
        titre: 'Prise des constantes',
        detail: constantesPrises ? (infirmier ? `par ${infirmier}` : null) : 'En attente',
        date: null,
        faite: constantesPrises,
      });
    }
    if (texte(c.orientation_infirmier)) {
      etapes.push({
        cle: 'orientation',
        titre: 'Orientation infirmière',
        detail: [texte(c.orientation_infirmier), texte(c.type_soins_infirmier)].filter(Boolean).join(' · '),
        date: null,
        faite: true,
      });
    }
    etapes.push({
      cle: 'medecin',
      titre: 'Consultation médicale',
      detail: medecin ? `Dr ${medecin.replace(/^dr\.?\s*/i, '')}` : 'En attente d’attribution',
      date: iso(c.registre_cree),
      faite: !!c.registre_cree || terminee,
    });
    for (const o of ords.values()) {
      etapes.push({ cle: 'ordonnance', titre: 'Ordonnance', detail: `${o.medicaments.length} médicament(s)${o.reference ? ` · ${o.reference}` : ''}`, date: iso(o.date), faite: true });
    }
    for (const b of examens) etapes.push({ cle: 'examen', titre: 'Bulletin d’examen', detail: texte(b.code_bulletin), date: iso(b.created_at), faite: true });
    for (const a of arrets) {
      etapes.push({ cle: 'arret', titre: 'Arrêt de travail', detail: [texte(a.code), a.nb_jour ? `${a.nb_jour} jour(s)` : null].filter(Boolean).join(' · ') || null, date: iso(a.created_at), faite: true });
    }
    for (const h of hospitalisations) {
      etapes.push({ cle: 'hospitalisation', titre: 'Hospitalisation', detail: [texte(h.code), texte(h.motif)].filter(Boolean).join(' · ') || null, date: iso(h.date) ?? iso(h.created_at), faite: true });
      if (h.end_date) etapes.push({ cle: 'sortie', titre: 'Sortie d’hospitalisation', detail: texte(h.mot_sortie), date: iso(h.end_date), faite: true });
    }
    etapes.push({
      cle: 'fin',
      titre: terminee ? 'Fin de l’intervention' : 'Intervention en cours',
      detail: issue ?? (terminee ? 'Standard' : 'En attente de clôture'),
      date: null,
      faite: terminee,
    });

    return {
      id: Number(c.id),
      code: texte(c.code_consultation) ?? `CONS-${c.id}`,
      date: c.created_at,
      hopital: String(c.hopital),
      service: texte(c.prestation) ?? texte(c.service) ?? 'Consultation générale',
      // Faite par l'infirmier·ère lui-même (« Consulter ») : lien vers le formulaire de consultation en lecture
      // Consultation de l'agent connecté : lien vers son formulaire de consultation (lecture)
      consultationDirecte: Number(role === 'doctor' ? c.doctor_id : c.infirmier_id) === agent.id,
      enLigne,
      urgence: Number(c.is_urgence) === 1,
      terminee,
      patient: {
        id: patientId,
        nom: nom(c.patient_nom, c.patient_prenom) ?? '—',
        code: texte(c.code_patient),
        genre: texte(c.gender),
        dateNaissance: texte(c.birth_date),
        imgUrl: texte(c.img_url),
      },
      equipe: {
        medecin,
        infirmier: infirmier ?? (enLigne ? 'Non applicable (consultation en ligne)' : 'Non attribué lors du tri'),
      },
      constantes,
      examen: {
        motif: texte(c.motif_consultation) ?? texte(c.motif_admission) ?? texte(c.motif_registre) ?? 'Non renseigné',
        examenPhysique: texte(c.examen_physique),
        diagnostic: texte(c.diagnostic_retenu) ?? texte(hosp?.diagnostic),
        observationInfirmiere: texte(c.observation_infirmiere),
      },
      ordonnances: [...ords.values()].map(({ date: _d, ...o }) => o),
      documents: { examen: examens.length > 0, arret: arrets.length > 0, hospitalisation: hospitalisations.length > 0 },
      fichiers: fichiersBruts.map((f) => ({
        id: String(f.id),
        consultationId: Number(f.consultation_id),
        libelle: String(f.libelle),
        nom: String(f.nom_original),
        type: String(f.type),
        taille: Number(f.taille),
        nature: f.nature === 'resultat' ? 'resultat' : 'demande',
        ajouteLe: f.created_at instanceof Date ? f.created_at.toISOString() : String(f.created_at),
      })),
      issue: {
        libelle: issue ?? 'Standard',
        justification: texte(c.issue_consultation_justification) ?? texte(hosp?.remark),
      },
      registre: c.registre_code
        ? {
            code: String(c.registre_code),
            type: texte(c.type_consultation),
            antecedents: {
              hta: texte(c.hta),
              alcool: texte(c.alcool),
              tabac: texte(c.tabac),
              drepanocytose: texte(c.drepanocytaire),
              traitementsAnterieurs: texte(c.traitement_medicamenteux_anterieur),
            },
          }
        : null,
      etapes,
    };
  }

  /**
   * Documents imprimables (ordonnance, bulletin d'examens, arrêt de travail) d'une consultation du dossier médical.
   * Accessible pour toute consultation du patient depuis son parcours (tous établissements).
   */
  async documentsParcours(userId: number, patientId: number, consultationId: number, role: 'infirmier' | 'doctor' = 'infirmier') {
    await this.agent(userId, role);
    const [c] = await this.db.query(
      `SELECT c.id, c.code_consultation, c.created_at, c.status,
              COALESCE(NULLIF(c.motif_consultation, ''), a.motif_consultation) AS motif,
              p.code_patient, p.gender, p.birth_date, p.telephone, pu.name AS patient_nom, pu.prenom AS patient_prenom,
              COALESCE(sr.name, fpl.residence_libre) AS residence,
              p.address AS patient_adresse, COALESCE(sn.name, fpl.lieu_naissance_libre) AS patient_lieu_naissance,
              h.label AS hopital, h.img_url AS hopital_logo, h.watermark_url AS hopital_filigrane, h.contact AS hopital_contact, h.localite,
              sh_loc.name AS hopital_localite, h.district_sanitaire,
              h.reference AS hopital_reference, h.nom_direction_generale,
              COALESCE(du.name, iu.name) AS medecin_nom, COALESCE(du.prenom, iu.prenom) AS medecin_prenom,
              COALESCE(dc.matricule, inf.matricule) AS matricule, COALESCE(dc.contact, inf.contact) AS medecin_contact, s.libelle AS medecin_service,
              rc.diagnostic_retenu
         FROM consultations c
         JOIN patients p ON p.id = c.patient_id
         JOIN users pu ON pu.id = p.user_id
         LEFT JOIN fm_patients_localites fpl ON fpl.patient_id = p.id
         LEFT JOIN sub_prefectures sr ON sr.id = p.residence_actuelle_id
         LEFT JOIN sub_prefectures sn ON sn.id = p.lieu_de_naissance_id
         LEFT JOIN admissions a ON a.id = c.admission_id
         LEFT JOIN doctors dc ON dc.id = c.doctor_id
         LEFT JOIN users du ON du.id = dc.user_id
         LEFT JOIN infirmiers inf ON inf.id = c.infirmier_id AND c.doctor_id IS NULL
         LEFT JOIN users iu ON iu.id = inf.user_id
         LEFT JOIN service_hospitals sh ON sh.id = COALESCE(dc.service_hospital_id, inf.service_hospital_id)
         LEFT JOIN services s ON s.id = sh.service_id
         LEFT JOIN hospitals h ON h.id = COALESCE(dc.hospital_id, c.hospital_id)
         LEFT JOIN sub_prefectures sh_loc ON sh_loc.id = h.localite
         LEFT JOIN registres r ON r.id = (SELECT MAX(id) FROM registres WHERE consultation_id = c.id)
         LEFT JOIN registre_consultation_curatives rc ON rc.id = (SELECT MAX(id) FROM registre_consultation_curatives WHERE registre_id = r.id)
        WHERE c.id = ? AND c.patient_id = ? AND c.deleted_at IS NULL
        LIMIT 1`,
      [consultationId, patientId],
    );
    if (!c) throw new NotFoundException('Consultation introuvable.');

    const [ordonnances, examens, [arret]] = await Promise.all([
      this.db.query(
        `SELECT o.id, o.reference, o.date, o.created_at AS o_created_at, pr.quantity, pr.dosage, pr.duration, pr.route_administration, pr.health_dietetic_advice, dr.name, dr.unite
           FROM ordonnances o
           LEFT JOIN prescriptions pr ON pr.ordonnance_id = o.id
           LEFT JOIN drugs dr ON dr.id = pr.drug_id
          WHERE o.consultation_id = ? AND o.deleted_at IS NULL
          ORDER BY o.id DESC, pr.id`,
        [consultationId],
      ),
      this.db.query(
        `SELECT b.code_bulletin, b.created_at, e.nature_examen
           FROM bulletin_examens b LEFT JOIN examens e ON e.bulletin_examen_id = b.id
          WHERE b.consultation_id = ? ORDER BY b.id DESC, e.id`,
        [consultationId],
      ),
      this.db.query('SELECT code, date_debut, date_fin, nb_jour, created_at FROM arret_travails WHERE consultation_id = ? ORDER BY id DESC LIMIT 1', [consultationId]),
    ]);
    const dateSql = (x: unknown) => (x instanceof Date ? x.toISOString().slice(0, 10) : texte(x)?.slice(0, 10) ?? null);
    const ord = ordonnances.filter((o: Ligne) => Number(o.id) === Number(ordonnances[0]?.id));
    const bulletin = examens.filter((e: Ligne) => e.code_bulletin === examens[0]?.code_bulletin);

    return {
      hopital: {
        nom: texte(c.hopital) ?? 'Hôpital',
        logo: texte(c.hopital_logo),
        contact: texte(c.hopital_contact),
        localite: texte(c.localite),
        district: texte(c.district_sanitaire),
        reference: texte(c.hopital_reference),
        direction: texte(c.nom_direction_generale),
        localiteNom: texte(c.hopital_localite),
        filigrane: texte(c.hopital_filigrane),
      },
      medecin: {
        nomSeul: texte(c.medecin_nom),
        prenom: texte(c.medecin_prenom),
        nom: nom(c.medecin_nom, c.medecin_prenom),
        service: texte(c.medecin_service),
        matricule: texte(c.matricule),
        contact: texte(c.medecin_contact),
      },
      patient: {
        nom: nom(c.patient_nom, c.patient_prenom) ?? '—',
        code: texte(c.code_patient) ?? '—',
        genre: texte(c.gender),
        dateNaissance: texte(c.birth_date),
        telephone: texte(c.telephone),
        residence: texte(c.residence),
        nomSeul: texte(c.patient_nom),
        prenom: texte(c.patient_prenom),
        naissanceBrute: texte(c.birth_date),
        lieuNaissance: texte(c.patient_lieu_naissance),
        adresse: texte(c.patient_adresse),
      },
      consultation: {
        code: texte(c.code_consultation) ?? `CONS-${c.id}`,
        date: c.created_at,
        motif: texte(c.motif),
        diagnostic: texte(c.diagnostic_retenu),
        terminee: Number(c.status) === 1,
      },
      ordonnance: ord.length
        ? {
            reference: texte(ord[0].reference),
            date: dateSql(ord[0].date),
            creeLe: ord[0].o_created_at,
            medicaments: ord
              .filter((o: Ligne) => o.name)
              .map((o: Ligne) => ({
                nom: String(o.name),
                unite: texte(o.unite),
                quantite: o.quantity !== null ? Number(o.quantity) : 1,
                posologie: texte(o.dosage),
                duree: texte(o.duration),
                voie: texte(o.route_administration),
                conseil: texte(o.health_dietetic_advice),
              })),
          }
        : null,
      examens: bulletin.length
        ? { code: texte(bulletin[0].code_bulletin), date: bulletin[0].created_at, liste: bulletin.map((e: Ligne) => texte(e.nature_examen)).filter(Boolean) }
        : null,
      arret: arret
        ? { code: texte(arret.code), debut: dateSql(arret.date_debut), fin: dateSql(arret.date_fin), nbJour: Number(arret.nb_jour), date: arret.created_at }
        : null,
    };
  }

  /** Lit un fichier joint d'une consultation (demande ou résultat d'expertise) depuis le parcours */
  async lireFichierParcours(userId: number, patientId: number, consultationId: number, docId: string, role: 'infirmier' | 'doctor' = 'infirmier') {
    await this.agent(userId, role);
    const [c] = await this.db.query('SELECT id FROM consultations WHERE id = ? AND patient_id = ? AND deleted_at IS NULL LIMIT 1', [consultationId, patientId]);
    if (!c) throw new NotFoundException('Intervention introuvable.');

    const refLiees: Ligne[] = await this.db.query(
      'SELECT consultation_origine_id, consultation_destination_id FROM fm_references WHERE consultation_origine_id = ? OR consultation_destination_id = ?',
      [consultationId, consultationId],
    );
    const idsDocs = new Set<number>([consultationId]);
    for (const r of refLiees) {
      if (r.consultation_origine_id) idsDocs.add(Number(r.consultation_origine_id));
      if (r.consultation_destination_id) idsDocs.add(Number(r.consultation_destination_id));
    }

    const [meta] = await this.db.query('SELECT consultation_id FROM fm_documents_references WHERE id = ? AND consultation_id IN (?) LIMIT 1', [docId, [...idsDocs]]);
    if (!meta) throw new NotFoundException('Fichier introuvable.');

    const lu = await lireDocument(this.db, Number(meta.consultation_id), docId);
    if (!lu) throw new NotFoundException('Fichier introuvable sur le serveur.');
    return lu;
  }

  /** Médicament saisi librement : réutilise l'existant dans `drugs` ou le crée */
  private async medicamentSaisi(nomMed: string, unite?: string): Promise<number> {
    const libelle = nomMed.trim().replace(/\s+/g, ' ');
    const [existant] = await this.db.query('SELECT id FROM drugs WHERE LOWER(TRIM(name)) = LOWER(?) ORDER BY id LIMIT 1', [libelle]);
    if (existant) return Number(existant.id);
    const now = laravelNow();
    const code = `SAISIE-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase()}`;
    const res = await this.db.query('INSERT INTO drugs (code, name, unite, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [
      code,
      libelle,
      (unite || 'UNITE').toUpperCase(),
      now,
      now,
    ]);
    return Number(res.insertId);
  }

  /** Vérifie l'identité du personnel avant modification/ajout depuis le dossier médical (compte de service) */
  async verifierPersonnelParcours(
    userId: number,
    patientId: number,
    consultationId: number,
    dto: VerifierPersonnelDto,
    role: 'infirmier' | 'doctor' = 'infirmier',
  ) {
    const ag = await this.agent(userId, role);
    const [c] = await this.db.query('SELECT id, created_at FROM consultations WHERE id = ? AND patient_id = ? AND deleted_at IS NULL LIMIT 1', [consultationId, patientId]);
    if (!c) throw new NotFoundException('Intervention introuvable.');
    verifierDelai24h(c.created_at);
    if (ag.compteService) {
      await verifierIdentiteConsultant(this.db, consultationId, dto);
    }
    return { autorise: true };
  }

  /** Complète les prescriptions (ordonnance, bulletin d'examens, arrêt de travail) d'une consultation depuis le dossier médical */
  async completerPrescriptions(
    userId: number,
    patientId: number,
    consultationId: number,
    dto: CompleterPrescriptionsDto,
    role: 'infirmier' | 'doctor' = 'infirmier',
    identite?: IdentitePersonnelSaisie,
  ) {
    const ag = await this.agent(userId, role);
    const [c] = await this.db.query('SELECT id, created_at FROM consultations WHERE id = ? AND patient_id = ? AND deleted_at IS NULL LIMIT 1', [consultationId, patientId]);
    if (!c) throw new NotFoundException('Intervention introuvable.');
    verifierDelai24h(c.created_at);
    if (ag.compteService) await verifierIdentiteConsultant(this.db, consultationId, identite ?? {});

    const medicaments = (dto.medicaments ?? []).filter((m) => m.drugId || m.nom?.trim());
    const examens = (dto.examens ?? []).map((e) => e.trim()).filter(Boolean);
    const arret = dto.arret;

    if (!medicaments.length && !examens.length && !arret) {
      throw new BadRequestException('Ajoutez au moins une prescription (ordonnance, examen ou arrêt de travail).');
    }

    if (medicaments.length) {
      const ids = [...new Set(medicaments.filter((m) => m.drugId).map((m) => Number(m.drugId)))];
      if (ids.length) {
        const trouves: Ligne[] = await this.db.query('SELECT id FROM drugs WHERE id IN (?)', [ids]);
        if (trouves.length !== ids.length) throw new BadRequestException("Un des médicaments de l'ordonnance est introuvable.");
      }
    }
    if (arret && arret.dateFin < arret.dateDebut) {
      throw new BadRequestException("La date de fin de l'arrêt de travail doit être après la date de début.");
    }

    const now = laravelNow();
    const aujourdhui = now.slice(0, 10);
    const suffixe = `${consultationId}${Date.now().toString().slice(-4)}`;
    const ajoutes: string[] = [];

    if (medicaments.length) {
      const res = await this.db.query(
        `INSERT INTO ordonnances (reference, type, consultation_id, status, date, created_at, updated_at) VALUES (?, 'externe', ?, 1, ?, ?, ?)`,
        [`ORD${suffixe}`, consultationId, aujourdhui, now, now],
      );
      const ordonnanceId = Number(res.insertId);
      for (const m of medicaments) {
        const drugId = m.drugId ? Number(m.drugId) : await this.medicamentSaisi(m.nom!, m.unite);
        await this.db.query(
          `INSERT INTO prescriptions (ordonnance_id, drug_id, quantity, dosage, route_administration, duration, health_dietetic_advice, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [ordonnanceId, drugId, m.quantite ?? 1, m.posologie ?? null, m.voie ?? null, m.duree ?? null, m.conseil ?? null, now, now],
        );
      }
      ajoutes.push('ordonnance');
    }

    if (examens.length) {
      const [existant] = await this.db.query('SELECT id FROM bulletin_examens WHERE consultation_id = ? ORDER BY id DESC LIMIT 1', [consultationId]);
      let bulletinId: number;
      if (existant) {
        bulletinId = Number(existant.id);
      } else {
        const res = await this.db.query('INSERT INTO bulletin_examens (code_bulletin, consultation_id, created_at, updated_at) VALUES (?, ?, ?, ?)', [
          `BE${suffixe}`,
          consultationId,
          now,
          now,
        ]);
        bulletinId = Number(res.insertId);
      }
      for (const nature of examens) {
        await this.db.query('INSERT INTO examens (code_examen, bulletin_examen_id, nature_examen, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [
          `EX${suffixe}`,
          bulletinId,
          nature,
          now,
          now,
        ]);
      }
      ajoutes.push("bulletin d'examens");
    }

    if (arret) {
      const [existant] = await this.db.query('SELECT id FROM arret_travails WHERE consultation_id = ? LIMIT 1', [consultationId]);
      if (existant) throw new BadRequestException('Un arrêt de travail existe déjà pour cette consultation.');
      await this.db.query(
        'INSERT INTO arret_travails (code, consultation_id, date_debut, date_fin, nb_jour, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [`ART${suffixe}`, consultationId, arret.dateDebut, arret.dateFin, arret.nbJour, now, now],
      );
      ajoutes.push('arrêt de travail');
    }

    return {
      success: true,
      message: `Enregistré avec succès (${ajoutes.join(', ')}).`,
    };
  }

  /** Ajoute des fichiers joints à une consultation depuis le dossier médical */
  async ajouterFichiersParcours(
    userId: number,
    patientId: number,
    consultationId: number,
    fichiers: Express.Multer.File[],
    libelles: string[],
    role: 'infirmier' | 'doctor' = 'infirmier',
    identite?: IdentitePersonnelSaisie,
  ) {
    const ag = await this.agent(userId, role);
    const [c] = await this.db.query('SELECT id, created_at FROM consultations WHERE id = ? AND patient_id = ? AND deleted_at IS NULL LIMIT 1', [consultationId, patientId]);
    if (!c) throw new NotFoundException('Intervention introuvable.');
    verifierDelai24h(c.created_at);
    if (ag.compteService) await verifierIdentiteConsultant(this.db, consultationId, identite ?? {});
    const n = await ajouterDocuments(this.db, consultationId, fichiers, libelles, userId, 'demande');
    return {
      success: true,
      message: `${n} document${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} au dossier de cette consultation.`,
    };
  }

  /** Modifie le motif, l'examen physique et le diagnostic retenu d'une consultation depuis le dossier médical */
  async modifierBilan(
    userId: number,
    patientId: number,
    consultationId: number,
    dto: ModifierBilanDto,
    role: 'infirmier' | 'doctor' = 'infirmier',
    identite?: IdentitePersonnelSaisie,
  ) {
    const ag = await this.agent(userId, role);
    const [c] = await this.db.query('SELECT id, created_at FROM consultations WHERE id = ? AND patient_id = ? AND deleted_at IS NULL LIMIT 1', [consultationId, patientId]);
    if (!c) throw new NotFoundException('Intervention introuvable.');
    verifierDelai24h(c.created_at);
    if (ag.compteService) await verifierIdentiteConsultant(this.db, consultationId, identite ?? {});

    const now = laravelNow();
    const motif = dto.motif.trim();
    const examenPhysique = dto.examenPhysique?.trim() || null;
    const diagnostic = dto.diagnostic?.trim() || null;

    await this.db.query('UPDATE consultations SET motif_consultation = ?, updated_at = ? WHERE id = ?', [motif, now, consultationId]);

    let [registre] = await this.db.query('SELECT id FROM registres WHERE consultation_id = ? ORDER BY id DESC LIMIT 1', [consultationId]);
    if (!registre) {
      const suffixe = `${consultationId}${Date.now().toString().slice(-4)}`;
      const res = await this.db.query(
        `INSERT INTO registres (code, type_consultation, consultation_id, issue_consultation, issue_consultation_justification, created_at, updated_at)
         VALUES (?, 'consultation curative', ?, NULL, NULL, ?, ?)`,
        [`RE${suffixe}`, consultationId, now, now],
      );
      registre = { id: Number(res.insertId) };
    }

    const [curative] = await this.db.query('SELECT id FROM registre_consultation_curatives WHERE registre_id = ? ORDER BY id DESC LIMIT 1', [registre.id]);
    if (curative) {
      await this.db.query(
        'UPDATE registre_consultation_curatives SET motif_consultation = ?, examen_physique = ?, diagnostic_retenu = ?, updated_at = ? WHERE id = ?',
        [motif, examenPhysique, diagnostic, now, curative.id],
      );
    } else {
      await this.db.query(
        'INSERT INTO registre_consultation_curatives (registre_id, motif_consultation, examen_physique, diagnostic_retenu, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [registre.id, motif, examenPhysique, diagnostic, now, now],
      );
    }

    return { success: true, message: 'Bilan médical mis à jour avec succès.' };
  }
}
