import { Logger } from '@nestjs/common';
import { SQL_EN_PERMISSION } from './permission-en-cours';

/**
 * ENVOI DE SMS — reprend Laravel : app/Repositories/SmsRepository.php (fournisseur 1smsafrica, API v3).
 * Configuration (.env) : SMS_ACTIF, YELLIKA_API_URL, YELLIKA_API_KEY, YELLIKA_SENDER_ID (mêmes noms que Laravel).
 * L'envoi ne bloque jamais l'action en cours : une erreur est seulement écrite dans les logs.
 */
const logger = new Logger('SMS');

/** Numéro au format attendu par 1smsafrica : chiffres seuls, préfixe 225 (comme Laravel) */
export function numeroSms(telephone: string): string {
  let n = telephone.replace(/\D/g, '');
  if (n.startsWith('00225')) n = n.slice(2);
  else if (!n.startsWith('225')) n = `225${n}`;
  return n;
}

/** Accents retirés pour rester en GSM 7 bits (comme Laravel) */
const sansAccents = (texte: string) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Envoie un SMS ; renvoie true si le fournisseur l'a accepté. Ne lève jamais d'erreur. */
export async function envoyerSms(telephone: string | null | undefined, message: string): Promise<boolean> {
  if (!telephone?.trim()) {
    logger.warn('Pas de numéro de téléphone : SMS non envoyé.');
    return false;
  }
  if (process.env.SMS_ACTIF === 'false') {
    logger.log(`SMS désactivé (SMS_ACTIF=false) — non envoyé à ${telephone}.`);
    return false;
  }
  const url = (process.env.YELLIKA_API_URL ?? 'https://app.1smsafrica.com/api/v3').replace(/\/+$/, '');
  const cle = process.env.YELLIKA_API_KEY?.trim();
  if (!cle) {
    logger.error('YELLIKA_API_KEY absent du .env : SMS non envoyé.');
    return false;
  }
  try {
    const rep = await fetch(`${url}/sms/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        recipient: numeroSms(telephone),
        sender_id: process.env.YELLIKA_SENDER_ID ?? 'GestPatient',
        message: sansAccents(message),
        type: 'plain',
      }),
      signal: AbortSignal.timeout(15000),
    });
    const corps = await rep.text();
    if (!rep.ok) {
      logger.warn(`1smsafrica a refusé le SMS (${rep.status}) : ${corps.slice(0, 300)}`);
      return false;
    }
    logger.log(`SMS envoyé à ${numeroSms(telephone)}.`);
    return true;
  } catch (e) {
    logger.error(`Envoi du SMS impossible : ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

/**
 * SMS d'affectation (pas d'équivalent dans Laravel : demandé pour ce projet).
 * Les infos sont relues dans la base à partir de la consultation créée.
 */
export async function smsAffectationPatient(db: { query: (sql: string, params?: unknown[]) => Promise<any[]> }, consultationId: number) {
  try {
    const [c] = await db.query(
      `SELECT p.telephone, u.name AS nom, u.prenom, h.label AS hopital, ps.libelle AS prestation, c.code_consultation,
              TRIM(CONCAT(COALESCE(du.name, ''), ' ', COALESCE(du.prenom, ''))) AS medecin
         FROM consultations c
         JOIN patients p ON p.id = c.patient_id
         JOIN users u ON u.id = p.user_id
         LEFT JOIN hospitals h ON h.id = c.hospital_id
         LEFT JOIN prestation_hospitals ph ON ph.id = c.prestation_hospital_id
         LEFT JOIN prestation_services ps ON ps.id = ph.prestation_service_id
         LEFT JOIN doctors d ON d.id = c.doctor_id
         LEFT JOIN users du ON du.id = d.user_id
        WHERE c.id = ? LIMIT 1`,
      [consultationId],
    );
    if (!c) return;
    const medecin = String(c.medecin ?? '').replace(/^dr\.?\s+/i, ''); // certains noms contiennent déjà « Dr »
    const date = new Date().toLocaleDateString('fr-FR', { timeZone: 'Africa/Abidjan' });
    const anonyme = !String(c.prenom ?? '').trim() && (String(c.nom ?? '').includes('/') || /^DM\d/i.test(String(c.nom ?? '')));
    const salutation = anonyme ? 'v' : `M/Mme ${[c.nom, c.prenom].filter(Boolean).join(' ')}, v`;
    const message =
      `GEMMA : ${salutation}ous etes pris(e) en charge le ${date}` +
      `${c.hopital ? ` a ${c.hopital}` : ''}${c.prestation ? ` pour : ${c.prestation}` : ''}` +
      `${medecin ? `, avec le Dr ${medecin}` : ''}. No de consultation : ${c.code_consultation}.`;
    await envoyerSms(c.telephone, message);
  } catch (e) {
    logger.error(`SMS d'affectation non envoyé : ${e instanceof Error ? e.message : e}`);
  }
}

/** SMS de bienvenue après l'inscription d'un patient (texte de Laravel, Secretariat\PatientController::addPatient) */
export function smsBienvenuePatient(p: { telephone: string; nom: string; prenom: string; codePatient: string }) {
  const lien = process.env.PATIENT_APP_URL ?? 'https://patient.gemma-ci.com';
  const anonyme = !p.prenom && (p.nom === p.codePatient || p.nom.includes('/'));
  const identite = anonyme ? '' : ` M/Mme ${[p.nom, p.prenom].filter(Boolean).join(' ')}`;
  const message = `Bienvenue sur GEMMA${identite}. Votre DM: ${p.codePatient}. L'application est disponible sur App Store et Play Store ou connectez-vous sur : ${lien}`;
  // Sans attendre : la réponse au soignant ne dépend pas du fournisseur SMS
  void envoyerSms(p.telephone, message);
}

export interface ParametresSmsTelemedecine {
  type: 'teleexpertise' | 'teleconsultation';
  externe: boolean;
  urgente?: boolean;
  demandeur: string;
  demandeurUserId: number;
  hopitalOrigineId: number;
  hopitalDemandeur?: string | null;
  datePrevue?: string | null;
  heurePrevue?: string | null;
  /** Personnel précis choisi (doctors.id) ; si absent, envoi à tout le personnel du service choisi */
  doctorDestinataireId?: number | null;
  serviceId?: number | null;
  serviceNom?: string | null;
  hopitalDestinationId?: number | null;
  districtOrigine?: string | null;
  horsDistrict?: boolean;
}

/**
 * SMS envoyé lors d'une demande de télémédecine (télé-expertise ou téléconsultation) :
 *  - si un personnel précis est choisi → SMS à ce personnel ;
 *  - sinon (envoi au service) → SMS à tous les personnels actifs du service sélectionné
 *    (médecins, sages-femmes et infirmiers) dans le périmètre visé (interne, hôpital cible, district ou DMHP).
 * Ne bloque jamais l'action en cours et ne mentionne pas le nom du patient (confidentialité).
 */
export async function smsDemandeTelemedecine(
  db: { query: (sql: string, params?: unknown[]) => Promise<any[]> },
  p: ParametresSmsTelemedecine,
): Promise<void> {
  try {
    let hopitalNom = p.hopitalDemandeur?.trim() || null;
    if (!hopitalNom && p.hopitalOrigineId) {
      const [h] = await db.query('SELECT label FROM hospitals WHERE id = ? LIMIT 1', [p.hopitalOrigineId]);
      hopitalNom = h?.label ? String(h.label).trim() : null;
    }

    const contacts: string[] = [];

    if (p.doctorDestinataireId) {
      const [dest] = await db.query(
        `SELECT d.contact
           FROM doctors d
          WHERE d.id = ? AND d.user_id <> ?
            AND d.status = 0 AND d.\`delete\` = 0 AND d.deleted_at IS NULL
            AND d.contact IS NOT NULL AND TRIM(d.contact) <> ''
          LIMIT 1`,
        [p.doctorDestinataireId, p.demandeurUserId],
      );
      if (dest?.contact) contacts.push(String(dest.contact));
    } else if (p.serviceId) {
      let filtreHopital = '';
      const paramsHopital: unknown[] = [];

      if (!p.externe) {
        filtreHopital = 'h.id = ?';
        paramsHopital.push(p.hopitalOrigineId);
      } else if (p.hopitalDestinationId) {
        filtreHopital = 'h.id = ?';
        paramsHopital.push(p.hopitalDestinationId);
      } else {
        filtreHopital = 'h.is_ucp_fm = 1 AND h.deleted_at IS NULL AND h.id <> ?';
        paramsHopital.push(p.hopitalOrigineId);
        if (p.districtOrigine) {
          if (p.horsDistrict) {
            filtreHopital += ' AND (h.district_sanitaire IS NULL OR h.district_sanitaire <> ?)';
          } else {
            filtreHopital += ' AND h.district_sanitaire = ?';
          }
          paramsHopital.push(p.districtOrigine);
        }
      }

      const [docs, infs] = await Promise.all([
        db.query(
          `SELECT DISTINCT d.contact
             FROM doctors d
             JOIN service_hospitals sh ON sh.id = d.service_hospital_id AND sh.service_id = ?
             JOIN hospitals h ON h.id = d.hospital_id
            WHERE d.user_id <> ?
              AND d.status = 0 AND d.\`delete\` = 0 AND d.deleted_at IS NULL
              AND d.contact IS NOT NULL AND TRIM(d.contact) <> ''
              AND NOT ${SQL_EN_PERMISSION('d.user_id')}
              AND ${filtreHopital}`,
          [p.serviceId, p.demandeurUserId, ...paramsHopital],
        ),
        db.query(
          `SELECT DISTINCT i.contact
             FROM infirmiers i
             JOIN hospitals h ON h.id = i.hospital_id
            WHERE i.user_id <> ?
              AND i.status = 0 AND i.\`delete\` = 0
              AND i.contact IS NOT NULL AND TRIM(i.contact) <> ''
              AND NOT ${SQL_EN_PERMISSION('i.user_id')}
              AND (
                EXISTS (SELECT 1 FROM service_hospitals sh WHERE sh.id = i.service_hospital_id AND sh.service_id = ?)
                OR EXISTS (SELECT 1 FROM service_infirmiers si JOIN service_hospitals sh2 ON sh2.id = si.service_hospital_id WHERE si.infirmier_id = i.id AND sh2.service_id = ?)
              )
              AND ${filtreHopital}`,
          [p.demandeurUserId, p.serviceId, p.serviceId, ...paramsHopital],
        ),
      ]);

      for (const r of [...docs, ...infs]) {
        if (r?.contact) contacts.push(String(r.contact));
      }
    }

    // Dédoublonnage par numéro normalisé
    const uniques = new Map<string, string>();
    for (const c of contacts) {
      const n = numeroSms(c);
      if (n.length >= 10 && !uniques.has(n)) uniques.set(n, c);
    }
    if (!uniques.size) {
      logger.log(`SMS télémédecine (${p.type}) : aucun numéro destinataire trouvé.`);
      return;
    }

    const typeLibelle = p.type === 'teleexpertise' ? (p.urgente ? 'tele-expertise urgente (delai 30 min)' : 'tele-expertise') : 'teleconsultation';
    const serviceTexte = !p.doctorDestinataireId && p.serviceNom ? ` pour le service ${p.serviceNom}` : '';
    const hopitalTexte = hopitalNom ? ` (${hopitalNom})` : '';
    let momentTexte = '';
    if (!p.urgente && p.datePrevue) {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(p.datePrevue);
      const dateFr = m ? `${m[3]}/${m[2]}/${m[1]}` : p.datePrevue;
      momentTexte = `, prevue le ${dateFr}${p.heurePrevue ? ` a ${p.heurePrevue}` : ''}`;
    }
    const message =
      `GEMMA : Nouvelle demande de ${typeLibelle}${serviceTexte} adressee par ${p.demandeur}${hopitalTexte}${momentTexte}. ` +
      'Connectez-vous a GEMMA pour la prendre en charge.';

    const resultats = await Promise.allSettled([...uniques.values()].map((tel) => envoyerSms(tel, message)));
    const envoyes = resultats.filter((r) => r.status === 'fulfilled' && r.value).length;
    logger.log(`SMS télémédecine (${p.type}) : ${envoyes}/${uniques.size} envoyé(s).`);
  } catch (e) {
    logger.error(`SMS télémédecine non envoyé : ${e instanceof Error ? e.message : e}`);
  }
}

export interface ParametresSmsReponseTeleexpertise {
  origineId: number;
  expertUserId: number;
  expertRole: 'doctor' | 'infirmier';
}

/**
 * SMS envoyé au personnel requérant lorsque l'expert envoie la réponse d'une télé-expertise.
 * Priorise le contact du personnel saisi en compte de service (fm_consultations_personnel),
 * sinon le contact du médecin/sage-femme ou de l'infirmier·ère à l'origine de la demande.
 * Ne bloque jamais l'action en cours et ne mentionne pas le nom du patient (confidentialité).
 */
export async function smsReponseTeleexpertise(
  db: { query: (sql: string, params?: unknown[]) => Promise<any[]> },
  p: ParametresSmsReponseTeleexpertise,
): Promise<void> {
  try {
    const [[demande], [expert]] = await Promise.all([
      db.query(
        `SELECT o.code_consultation,
                fcp.contact AS personnel_contact,
                od.contact AS doctor_contact, od.user_id AS doctor_user_id,
                oi.contact AS infirmier_contact, oi.user_id AS infirmier_user_id
           FROM fm_references fr
           JOIN consultations o ON o.id = fr.consultation_origine_id
           LEFT JOIN fm_consultations_personnel fcp ON fcp.consultation_id = o.id
           LEFT JOIN doctors od ON od.id = COALESCE(fr.doctor_origine_id, o.doctor_id)
                 AND od.status = 0 AND od.\`delete\` = 0 AND od.deleted_at IS NULL
           LEFT JOIN infirmiers oi ON oi.id = o.infirmier_id
                 AND fr.doctor_origine_id IS NULL AND o.doctor_id IS NULL
                 AND oi.status = 0 AND oi.\`delete\` = 0
          WHERE fr.consultation_origine_id = ?
          LIMIT 1`,
        [p.origineId],
      ),
      p.expertRole === 'infirmier'
        ? db.query(
            `SELECT u.name, u.prenom, h.label AS hopital
               FROM infirmiers i
               JOIN users u ON u.id = i.user_id
               LEFT JOIN hospitals h ON h.id = i.hospital_id
              WHERE i.user_id = ?
              LIMIT 1`,
            [p.expertUserId],
          )
        : db.query(
            `SELECT u.name, u.prenom, h.label AS hopital
               FROM doctors d
               JOIN users u ON u.id = d.user_id
               LEFT JOIN hospitals h ON h.id = d.hospital_id
              WHERE d.user_id = ? AND d.deleted_at IS NULL
              LIMIT 1`,
            [p.expertUserId],
          ),
    ]);

    if (!demande) return;

    const contactPersonnel = demande.personnel_contact ? String(demande.personnel_contact).trim() : '';
    const requerantUserId = demande.doctor_user_id ? Number(demande.doctor_user_id) : demande.infirmier_user_id ? Number(demande.infirmier_user_id) : null;
    if (!contactPersonnel && requerantUserId === p.expertUserId) return;

    const contact =
      contactPersonnel ||
      (demande.doctor_contact ? String(demande.doctor_contact).trim() : '') ||
      (demande.infirmier_contact ? String(demande.infirmier_contact).trim() : '');

    if (!contact) {
      logger.log(`SMS réponse télé-expertise (#${p.origineId}) : aucun numéro trouvé pour le requérant.`);
      return;
    }

    const nomComplet = `${expert?.name ?? ''} ${expert?.prenom ?? ''}`.trim();
    const expertLibelle =
      p.expertRole === 'infirmier'
        ? nomComplet
          ? `Inf. ${nomComplet}`
          : 'un infirmier'
        : nomComplet
          ? `Dr ${nomComplet.replace(/^dr\.?\s*/i, '')}`
          : 'un medecin';
    const hopitalTexte = expert?.hopital ? ` (${String(expert.hopital).trim()})` : '';
    const codeTexte = demande.code_consultation ? ` (${String(demande.code_consultation).trim()})` : '';

    const message =
      `GEMMA : La reponse a votre demande de tele-expertise${codeTexte} a ete envoyee par ${expertLibelle}${hopitalTexte}. ` +
      `Consultez-la dans GEMMA (Reponses d'expertise).`;

    await envoyerSms(contact, message);
  } catch (e) {
    logger.error(`SMS réponse télé-expertise non envoyé : ${e instanceof Error ? e.message : e}`);
  }
}
