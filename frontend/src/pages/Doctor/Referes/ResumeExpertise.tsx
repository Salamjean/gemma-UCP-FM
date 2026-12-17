import { useEffect, useState } from 'react';
import { FaArrowLeft, FaDownload, FaPrint } from 'react-icons/fa';
import { useNavigate, useParams } from 'react-router-dom';
import { alerte, messageErreur } from '../../../services/alertes';
import { apiReferes, uploadUrl } from '../../../services/api';
import c from '../../../styles/espace.module.css';
import type { RefereDetail as Detail } from '../../../types';
import { age } from '../../Infirmier/GestionPatients/DossierMedical/outils';
import s from '../Documents/FicheReference.module.css';

const dateHeure = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

const naissance = (x: string | null) => (x ? (/^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10).split('-').reverse().join('/') : x) : null);

const CONSTANTES: [keyof Detail['constantes'], string, string][] = [
  ['tension', 'Tension artérielle', 'mmHg'],
  ['temperature', 'Température', '°C'],
  ['pouls', 'Pouls', 'bpm'],
  ['saturation', 'Saturation O₂', '%'],
  ['poids', 'Poids', 'kg'],
  ['taille', 'Taille', 'cm'],
  ['imc', 'IMC', 'kg/m²'],
  ['glycemieAJeun', 'Glycémie à jeun', 'g/l'],
  ['frequenceRespiratoire', 'Fréq. respiratoire', 'c/min'],
];

/**
 * MÉDECIN (EXPERT) > TÉLÉ-EXPERTISE > RÉSUMÉ (format A4 imprimable et téléchargeable en PDF)
 * Présente le résumé complet de la demande du médecin / infirmier·ère requérant
 * (patient, motif, constantes, bilan clinique, prescriptions, documents et avis d'expertise).
 */
export default function ResumeExpertise({ espace = 'medecin' }: { espace?: 'medecin' | 'infirmier' } = {}) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [d, setD] = useState<Detail | null>(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    apiReferes(espace)
      .detail(Number(id))
      .then(setD)
      .catch((e) => {
        setErreur(true);
        alerte.echec(`Impossible de charger le résumé : ${messageErreur(e)}`);
      });
  }, [id, espace]);

  // Nom du fichier PDF proposé par le navigateur lors de l'impression / enregistrement PDF
  useEffect(() => {
    if (!d) return;
    const ancien = document.title;
    document.title = `Resume_tele_expertise_${d.patient.nom.replace(/\s+/g, '_')}_${d.code}`;
    return () => {
      document.title = ancien;
    };
  }, [d]);

  const ligne = (libelle: string, valeur: string | null | undefined) => (
    <div className={s.ligne}>
      <dt>{libelle}</dt>
      <dd>{valeur || '—'}</dd>
    </div>
  );

  const lancerImpressionPdf = () => window.print();

  return (
    <div className={c.page}>
      <header className={`${c.entete} ${s.nonImprime}`}>
        <div>
          <p className={c.surtitre}>Télé-expertise</p>
          <h1 className={c.titre}>Résumé de la demande</h1>
        </div>
        <div className={c.boutons}>
          <button type="button" className={c.secondaire} onClick={() => navigate(-1)}>
            <FaArrowLeft aria-hidden="true" /> Retour
          </button>
          <button type="button" className={c.secondaire} onClick={lancerImpressionPdf} disabled={!d}>
            <FaPrint aria-hidden="true" /> Imprimer
          </button>
          <button type="button" className={c.principal} onClick={lancerImpressionPdf} disabled={!d}>
            <FaDownload aria-hidden="true" /> Télécharger en PDF
          </button>
        </div>
      </header>

      {!d ? (
        <section className={c.bloc}>
          <p className={c.vide}>{erreur ? 'Résumé introuvable ou non accessible.' : 'Chargement du résumé…'}</p>
        </section>
      ) : (
        <div className={s.zone}>
          <article className={s.feuille}>
            {/* En-tête : établissement demandeur */}
            <header className={s.enTete}>
              <div className={s.origine}>
                {d.hopitalLogo && <img src={d.hopitalLogo.startsWith('http') ? d.hopitalLogo : uploadUrl('hospital', d.hopitalLogo)} alt="" />}
                <div>
                  <strong>{d.hopital ?? 'Établissement demandeur'}</strong>
                  {d.hopitalContact && <small>Tél. {d.hopitalContact}</small>}
                  <small>
                    Télé-expertise {d.type === 'externe' ? 'externe' : 'interne'} · {d.urgente ? 'Urgente (< 30 min)' : 'Programmée (24–48 h)'}
                  </small>
                </div>
              </div>
              <div className={s.numero}>
                <strong>N° {d.code}</strong>
                <small>{dateHeure(d.date)}</small>
              </div>
            </header>

            <h2 className={s.titre}>Résumé de demande de télé-expertise</h2>

            {/* 1. Identité du patient */}
            <section className={s.bloc}>
              <h3>Informations du patient</h3>
              <dl className={s.grille}>
                {ligne('Nom et prénoms', d.patient.nom)}
                {ligne('N° de dossier', d.patient.code)}
                {ligne('Sexe', d.patient.genre ? (d.patient.genre.toLowerCase().startsWith('f') ? 'Féminin' : 'Masculin') : null)}
                {ligne(
                  'Date de naissance / Âge',
                  [naissance(d.patient.dateNaissance), age(d.patient.dateNaissance)].filter(Boolean).join(' · ') || null,
                )}
                {ligne('Téléphone', d.patient.telephone)}
                {ligne('Groupe sanguin', d.patient.groupeSanguin)}
                {ligne('Allergies', d.patient.allergies ?? 'Aucune connue')}
              </dl>
            </section>

            {/* 2. Requérant & destinataire */}
            <section className={s.bloc}>
              <h3>Demandeur &amp; prise en charge</h3>
              <dl className={s.grille}>
                {ligne('Médecin / agent requérant', d.referePar)}
                {ligne('Service d’origine', d.service)}
                {ligne('Établissement d’origine', d.hopital)}
                {ligne('Service sollicité', d.serviceReference)}
                {ligne(
                  'Prise en charge prévue',
                  d.datePrevue ? `${d.datePrevue.split('-').reverse().join('/')}${d.heurePrevue ? ` à ${d.heurePrevue}` : ''}` : null,
                )}
                {ligne('Médecin expert en charge', d.expertNom ?? (d.priseEnCharge?.par ? `Dr ${d.priseEnCharge.par.replace(/^dr\.?\s*/i, '')}` : null))}
              </dl>
            </section>

            {/* 3. Antécédents médicaux & chirurgicaux */}
            <section className={s.bloc}>
              <h3>Antécédents médicaux</h3>
              <dl className={s.grille}>
                {ligne('HTA', d.antecedents?.hta)}
                {ligne('Alcool', d.antecedents?.alcool)}
                {ligne('Tabac', d.antecedents?.tabac)}
                {ligne('Drépanocytaire', d.antecedents?.drepanocytaire)}
                {ligne(
                  'Antécédent médical',
                  [d.antecedents?.antecedentMedical, d.antecedents?.autreAntecedentMedical].filter(Boolean).join(' — ') || null,
                )}
                {ligne(
                  'Antécédent chirurgical',
                  [d.antecedents?.antecedentChirurgical, d.antecedents?.nomOperation, d.antecedents?.autreAntecedentChirurgical].filter(Boolean).join(' — ') || null,
                )}
                {ligne('Traitement médicamenteux', d.antecedents?.traitementMedicamenteux)}
                {ligne('Traitements antérieurs', d.antecedents?.traitementAnterieur)}
                {(d.antecedents?.grossesse || d.antecedents?.ddr || d.antecedents?.descriptionGrossesse) && (
                  <>
                    {ligne('En cours de grossesse', d.antecedents?.grossesse)}
                    {ligne('DDR', d.antecedents?.ddr)}
                    {d.antecedents?.descriptionGrossesse && ligne('Précision grossesse', d.antecedents.descriptionGrossesse)}
                  </>
                )}
              </dl>
            </section>

            {/* 4. Constantes */}
            <section className={s.bloc}>
              <h3>Constantes enregistrées</h3>
              <dl className={s.constantes}>
                {CONSTANTES.map(([cle, libelle, unite]) => (
                  <div key={cle}>
                    <dt>{libelle}</dt>
                    <dd>{d.constantes[cle] ? `${d.constantes[cle]} ${unite}` : '—'}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {/* 5. Examen physique & diagnostic retenu */}
            <section className={s.bloc}>
              <h3>Examen physique &amp; diagnostic retenu</h3>
              <dl className={s.grille}>
                {ligne('Motif de la télé-expertise', d.justification)}
                {ligne('Motif de consultation', d.motif)}
              </dl>
              <div>
                <strong style={{ fontSize: '0.82rem', color: '#5d6b82' }}>Examen physique :</strong>
                <p className={s.texte}>{d.examenPhysique ?? 'Non renseigné'}</p>
              </div>
              <div>
                <strong style={{ fontSize: '0.82rem', color: '#5d6b82' }}>Diagnostic retenu :</strong>
                <p className={s.texte}>{d.diagnostic ?? 'Non renseigné'}</p>
              </div>
              {d.autresPathologies && (
                <div>
                  <strong style={{ fontSize: '0.82rem', color: '#5d6b82' }}>Autres pathologies associées :</strong>
                  <p className={s.texte}>{d.autresPathologies}</p>
                </div>
              )}
            </section>

            {/* 6. Examens complémentaires & dépistages */}
            <section className={s.bloc}>
              <h3>Examens complémentaires &amp; dépistage</h3>
              <dl className={s.grille}>
                {ligne('TDR paludisme', d.depistages?.tdrPaludisme)}
                {ligne('Goutte épaisse', d.depistages?.goutteEpaisse)}
                {ligne('Recherche de tuberculose', d.depistages?.tuberculose)}
                {ligne('CDIP proposé', d.depistages?.cdipPropose)}
                {ligne('CDIP réalisé', d.depistages?.cdipRealise)}
                {d.depistages?.codeDepistage && ligne('Code dépistage client', d.depistages.codeDepistage)}
                {ligne('MILDA éligible', d.depistages?.mildaEligible)}
                {ligne('MILDA remise', d.depistages?.mildaRemise)}
              </dl>
            </section>

            {/* 5. Prescriptions, examens et documents joints par le requérant */}
            {(d.prescriptions.length > 0 || d.examens.length > 0 || d.documents.length > 0) && (
              <section className={s.bloc}>
                <h3>Prescriptions, examens &amp; documents du requérant</h3>
                {d.prescriptions.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
                    {d.prescriptions.map((p, i) => (
                      <li key={i}>
                        <strong>{p.nom}</strong>
                        {[p.quantite ? ` ×${p.quantite}` : '', p.posologie, p.duree].filter(Boolean).join(' · ')
                          ? ` — ${[p.quantite ? `×${p.quantite}` : '', p.posologie, p.duree].filter(Boolean).join(' · ')}`
                          : ''}
                      </li>
                    ))}
                  </ul>
                )}
                {d.examens.length > 0 && (
                  <p className={s.texte}>
                    <strong>Examens demandés :</strong> {d.examens.join(', ')}
                  </p>
                )}
                {d.documents.length > 0 && (
                  <p className={s.texte}>
                    <strong>Documents partagés ({d.documents.length}) :</strong> {d.documents.map((doc) => doc.libelle).join(', ')}
                  </p>
                )}
              </section>
            )}

            {/* 8. Réponse de l'expert si déjà envoyée */}
            {d.resultat && (
              <section className={s.bloc}>
                <h3>Réponse de l’expert ({dateHeure(d.resultat.le)})</h3>
                {d.resultat.conduite && (
                  <div>
                    <strong style={{ fontSize: '0.82rem', color: '#5d6b82' }}>Consignes au requérant / conduite à tenir :</strong>
                    <p className={s.texte}>{d.resultat.conduite}</p>
                  </div>
                )}
                {d.resultat.avis && (
                  <div>
                    <strong style={{ fontSize: '0.82rem', color: '#5d6b82' }}>Avis / conclusion :</strong>
                    <p className={s.texte}>{d.resultat.avis}</p>
                  </div>
                )}
              </section>
            )}

            <footer className={s.pied}>
              <div>
                <small>Demandé par</small>
                <strong>{d.referePar ?? '—'}</strong>
              </div>
              <div className={s.signature}>
                <small>Médecin expert</small>
                <strong>{d.expertNom ?? (d.priseEnCharge?.par ? `Dr ${d.priseEnCharge.par.replace(/^dr\.?\s*/i, '')}` : 'Cachet et signature')}</strong>
              </div>
            </footer>
          </article>
        </div>
      )}
    </div>
  );
}

export const ResumeExpertiseInfirmier = () => <ResumeExpertise espace="infirmier" />;
