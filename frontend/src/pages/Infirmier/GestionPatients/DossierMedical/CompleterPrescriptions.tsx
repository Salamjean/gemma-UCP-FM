import { useEffect, useRef, useState } from 'react';
import {
  FaCheck,
  FaFileAlt,
  FaFileImage,
  FaFilePdf,
  FaFlask,
  FaNotesMedical,
  FaPaperclip,
  FaPills,
  FaPlus,
  FaSearch,
  FaTimes,
  FaTrashAlt,
} from 'react-icons/fa';
import { alerte, messageErreur } from '../../../../services/alertes';
import { apiAgent, apiFormulaireConsultation, type EspaceAgent } from '../../../../services/api';
import c from '../../../../styles/espace.module.css';
import type { InterventionDossier, MedicamentPrescrit, PersonnelConsultant } from '../../../../types';
import s from './CompleterPrescriptions.module.css';

const EXAMENS_COURANTS = [
  'NFS',
  'Glycémie',
  'Goutte épaisse',
  'TDR paludisme',
  'Créatinine',
  'Urée',
  'Transaminases',
  'CRP',
  'ECBU',
  'Radiographie thoracique',
  'Échographie abdominale',
  'Sérologie VIH',
];
const VOIES = ['Orale', 'Injectable (IV)', 'Injectable (IM)', 'Cutanée', 'Rectale', 'Inhalée', 'Oculaire'];
const FORMATS = '.pdf,.jpg,.jpeg,.png,.doc,.docx';
const TAILLE_MAX = 10 * 1024 * 1024;

type Onglet = 'examens' | 'arret' | 'ordonnance' | 'fichiers';
type Piece = { libelle: string; fichier: File };

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const ajouterJours = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(n, 1) - 1);
  return d.toISOString().slice(0, 10);
};
const taille = (o: number) => (o < 1024 * 1024 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1024 / 1024).toFixed(1)} Mo`);
const iconeDoc = (t: string) => (t.includes('pdf') ? FaFilePdf : t.startsWith('image/') ? FaFileImage : FaFileAlt);
const libelleDefaut = (f: File) => f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 191) || 'Document';

interface Props {
  espace: EspaceAgent;
  patientId: number;
  intervention: InterventionDossier;
  identite?: PersonnelConsultant | null;
  onFermer: () => void;
  onEnregistre: () => void;
}

/**
 * Modale « Compléter prescriptions & documents » ouverte depuis le dossier médical complet.
 * Permet d'ajouter : bulletin d'examens, arrêt de travail, ordonnance et/ou fichiers joints.
 */
export default function CompleterPrescriptions({ espace, patientId, intervention, identite, onFermer, onEnregistre }: Props) {
  const [onglet, setOnglet] = useState<Onglet>(
    !intervention.documents.examen ? 'examens' : intervention.ordonnances.length === 0 ? 'ordonnance' : 'fichiers',
  );
  const [envoi, setEnvoi] = useState(false);

  // 1. Examens
  const [examens, setExamens] = useState<string[]>([]);
  const [examenSaisi, setExamenSaisi] = useState('');

  // 2. Arrêt de travail
  const [arretActif, setArretActif] = useState(false);
  const [arretDebut, setArretDebut] = useState(aujourdhui());
  const [arretJours, setArretJours] = useState(3);
  const arretFin = ajouterJours(arretDebut, arretJours);

  // 3. Ordonnance
  const [medicaments, setMedicaments] = useState<MedicamentPrescrit[]>([]);
  const [recherche, setRecherche] = useState('');
  const [resultats, setResultats] = useState<{ id: number; nom: string; unite: string | null }[]>([]);
  const [chercheEnCours, setChercheEnCours] = useState(false);
  const [voieAutre, setVoieAutre] = useState<Record<string, boolean>>({});

  // 4. Fichiers joints
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [libellePiece, setLibellePiece] = useState('');
  const champFichier = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const surEchap = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !envoi) onFermer();
    };
    window.addEventListener('keydown', surEchap);
    return () => window.removeEventListener('keydown', surEchap);
  }, [envoi, onFermer]);

  // Recherche de médicaments
  useEffect(() => {
    const q = recherche.trim();
    if (q.length < 2) {
      setResultats([]);
      return;
    }
    setChercheEnCours(true);
    const t = setTimeout(() => {
      apiFormulaireConsultation(espace === 'medecin' ? 'medecin' : 'infirmier')
        .medicaments(q)
        .then(setResultats)
        .catch(() => setResultats([]))
        .finally(() => setChercheEnCours(false));
    }, 300);
    return () => clearTimeout(t);
  }, [recherche, espace]);

  const ajouterExamen = (nom: string) => {
    const n = nom.trim();
    if (!n || examens.some((e) => e.toLowerCase() === n.toLowerCase())) return;
    setExamens((x) => [...x, n]);
    setExamenSaisi('');
  };

  const ajouterMedicament = (m: { id: number | null; nom: string; unite: string | null }) => {
    if (medicaments.some((x) => (m.id ? x.drugId === m.id : x.nom.trim().toLowerCase() === m.nom.trim().toLowerCase()))) {
      alerte.attention('Ce médicament est déjà ajouté.');
      return;
    }
    setMedicaments((x) => [...x, { drugId: m.id, nom: m.nom, unite: m.unite, quantite: null, posologie: null, duree: null, voie: null, conseil: null }]);
    setRecherche('');
    setResultats([]);
  };

  const majMed = (i: number, patch: Partial<MedicamentPrescrit>) =>
    setMedicaments((x) => x.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  const ajouterFichier = (f: File | undefined) => {
    if (!f) return;
    if (f.size > TAILLE_MAX) {
      alerte.attention(`« ${f.name} » dépasse 10 Mo.`);
      if (champFichier.current) champFichier.current.value = '';
      return;
    }
    setPieces((x) => [...x, { libelle: libellePiece.trim() || libelleDefaut(f), fichier: f }]);
    setLibellePiece('');
    if (champFichier.current) champFichier.current.value = '';
  };

  const totalAjouts = examens.length + (arretActif ? 1 : 0) + medicaments.length + pieces.length;

  const enregistrer = async () => {
    if (totalAjouts === 0) {
      alerte.attention('Ajoutez au moins un examen, un arrêt de travail, un médicament ou un fichier avant d’enregistrer.');
      return;
    }
    setEnvoi(true);
    try {
      const patientsApi = apiAgent(espace).patients;
      if (examens.length > 0 || arretActif || medicaments.length > 0) {
        await patientsApi.completerPrescriptions(
          patientId,
          intervention.id,
          {
            ...(examens.length ? { examens } : {}),
            ...(arretActif ? { arret: { dateDebut: arretDebut, dateFin: arretFin, nbJour: arretJours } } : {}),
            ...(medicaments.length
              ? {
                  medicaments: medicaments.map((m) => ({
                    ...(m.drugId ? { drugId: m.drugId } : { nom: m.nom, ...(m.unite ? { unite: m.unite } : {}) }),
                    ...(m.quantite ? { quantite: m.quantite } : {}),
                    ...(m.posologie ? { posologie: m.posologie } : {}),
                    ...(m.duree ? { duree: m.duree } : {}),
                    ...(m.voie ? { voie: m.voie } : {}),
                  })),
                }
              : {}),
          },
          identite,
        );
      }
      if (pieces.length > 0) {
        const fd = new FormData();
        pieces.forEach((p) => {
          fd.append('fichiers', p.fichier);
          fd.append('libelles', p.libelle);
        });
        await patientsApi.ajouterFichiersParcours(patientId, intervention.id, fd, identite);
      }
      alerte.succes('Prescriptions et documents enregistrés avec succès.');
      onEnregistre();
    } catch (e) {
      alerte.echec(`Enregistrement impossible : ${messageErreur(e)}`);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className={s.fond} role="dialog" aria-modal="true" aria-label="Compléter prescriptions et documents" onClick={() => !envoi && onFermer()}>
      <div className={s.boite} onClick={(e) => e.stopPropagation()}>
        <header className={s.entete}>
          <div>
            <h2>Ajouter des prescriptions ou documents</h2>
            <p>
              Intervention N° {intervention.code} · {intervention.motif}
            </p>
          </div>
          <button type="button" className={s.fermer} onClick={onFermer} disabled={envoi} aria-label="Fermer">
            <FaTimes />
          </button>
        </header>

        <nav className={s.onglets} aria-label="Type d'ajout">
          <button type="button" className={`${s.onglet} ${onglet === 'examens' ? s.ongletActif : ''}`} onClick={() => setOnglet('examens')}>
            <FaFlask aria-hidden="true" /> Bulletin d’examens
            {examens.length > 0 && <span className={s.pastille}>{examens.length}</span>}
          </button>
          <button type="button" className={`${s.onglet} ${onglet === 'arret' ? s.ongletActif : ''}`} onClick={() => setOnglet('arret')}>
            <FaNotesMedical aria-hidden="true" /> Arrêt de travail
            {arretActif && <span className={s.pastille}>1</span>}
          </button>
          <button type="button" className={`${s.onglet} ${onglet === 'ordonnance' ? s.ongletActif : ''}`} onClick={() => setOnglet('ordonnance')}>
            <FaPills aria-hidden="true" /> Ordonnance
            {medicaments.length > 0 && <span className={s.pastille}>{medicaments.length}</span>}
          </button>
          <button type="button" className={`${s.onglet} ${onglet === 'fichiers' ? s.ongletActif : ''}`} onClick={() => setOnglet('fichiers')}>
            <FaPaperclip aria-hidden="true" /> Documents / Fichiers
            {pieces.length > 0 && <span className={s.pastille}>{pieces.length}</span>}
          </button>
        </nav>

        <div className={s.corps}>
          {/* 1. Bulletin d'examens */}
          {onglet === 'examens' && (
            <>
              {intervention.documents.examen && (
                <p className={s.info}>Un bulletin d’examens existe déjà pour cette intervention : les examens ajoutés ici y seront complétés.</p>
              )}
              <div className={s.ajoutLigne}>
                <input
                  value={examenSaisi}
                  onChange={(e) => setExamenSaisi(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      ajouterExamen(examenSaisi);
                    }
                  }}
                  placeholder="Nature de l’examen…"
                />
                <button type="button" className={c.secondaire} onClick={() => ajouterExamen(examenSaisi)}>
                  <FaPlus aria-hidden="true" /> Ajouter
                </button>
              </div>
              <div className={s.suggestions}>
                {EXAMENS_COURANTS.filter((e) => !examens.includes(e)).map((e) => (
                  <button key={e} type="button" onClick={() => ajouterExamen(e)}>
                    + {e}
                  </button>
                ))}
              </div>
              {examens.length === 0 ? (
                <p className={s.note}>Aucun examen sélectionné pour l’instant.</p>
              ) : (
                <div className={s.puces}>
                  {examens.map((e) => (
                    <span key={e} className={s.puce}>
                      {e}
                      <button type="button" onClick={() => setExamens((x) => x.filter((y) => y !== e))} aria-label={`Retirer ${e}`}>
                        <FaTimes />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}

          {/* 2. Arrêt de travail */}
          {onglet === 'arret' && (
            <>
              {intervention.documents.arret ? (
                <p className={s.info}>Un arrêt de travail a déjà été délivré pour cette intervention.</p>
              ) : (
                <>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', fontWeight: 600, cursor: 'pointer' }}>
                    <input type="checkbox" checked={arretActif} onChange={(e) => setArretActif(e.target.checked)} />
                    Délivrer un arrêt de travail pour cette intervention
                  </label>
                  {arretActif && (
                    <div className={s.troisColonnes}>
                      <label className={s.champ}>
                        <span>Début</span>
                        <input type="date" value={arretDebut} onChange={(e) => setArretDebut(e.target.value)} />
                      </label>
                      <label className={s.champ}>
                        <span>Nombre de jours</span>
                        <input type="number" min={1} value={arretJours} onChange={(e) => setArretJours(Math.max(1, Number(e.target.value) || 1))} />
                      </label>
                      <label className={s.champ}>
                        <span>Fin (calculée)</span>
                        <input type="date" value={arretFin} readOnly />
                      </label>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* 3. Ordonnance */}
          {onglet === 'ordonnance' && (
            <>
              {intervention.ordonnances.length > 0 && (
                <p className={s.info}>Une ordonnance existe déjà : les médicaments saisis ici créeront une ordonnance complémentaire.</p>
              )}
              <div className={s.rechercheBox}>
                <label className={s.recherche}>
                  <FaSearch aria-hidden="true" />
                  <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Rechercher un médicament (2 lettres minimum)…" />
                  {chercheEnCours && <small>…</small>}
                </label>
                {recherche.trim().length >= 2 && !chercheEnCours && (
                  <ul className={s.resultats}>
                    {resultats.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => ajouterMedicament(r)}>
                          <span>
                            {r.nom} {r.unite ? `(${r.unite})` : ''}
                          </span>
                          <FaPlus aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                    {!resultats.some((r) => r.nom.trim().toLowerCase() === recherche.trim().toLowerCase()) && (
                      <li>
                        <button type="button" onClick={() => ajouterMedicament({ id: null, nom: recherche.trim(), unite: null })}>
                          <span>
                            Ajouter « <strong>{recherche.trim()}</strong> »
                          </span>
                          <FaPlus aria-hidden="true" />
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </div>

              {medicaments.length === 0 ? (
                <p className={s.note}>Aucun médicament ajouté pour l’instant.</p>
              ) : (
                <ul className={s.medicaments}>
                  {medicaments.map((m, i) => {
                    const cle = `${m.drugId ?? 'saisi'}-${m.nom}`;
                    const estAutre = !!voieAutre[cle] || (!!m.voie && !VOIES.includes(m.voie));
                    return (
                      <li key={cle}>
                        <div className={s.medTitre}>
                          <strong>{m.nom}</strong>
                          <button
                            type="button"
                            className={s.retirer}
                            onClick={() => setMedicaments((x) => x.filter((_, j) => j !== i))}
                            aria-label={`Retirer ${m.nom}`}
                          >
                            <FaTimes />
                          </button>
                        </div>
                        <div className={s.medChamps}>
                          <label>
                            <small>Posologie</small>
                            <input value={m.posologie ?? ''} onChange={(e) => majMed(i, { posologie: e.target.value || null })} placeholder="1 cp × 3 / jour" />
                          </label>
                          <label>
                            <small>Durée</small>
                            <input value={m.duree ?? ''} onChange={(e) => majMed(i, { duree: e.target.value || null })} placeholder="5 jours" />
                          </label>
                          <label>
                            <small>Quantité (Unité de la forme galénique)</small>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={m.quantite ?? ''}
                              placeholder="Ex. 2"
                              onChange={(e) => {
                                const brut = e.target.value.replace(/\D/g, '');
                                const n = brut ? parseInt(brut, 10) : null;
                                majMed(i, { quantite: n && n > 0 ? n : null });
                              }}
                            />
                          </label>
                          <label>
                            <small>Voie</small>
                            <select
                              value={estAutre ? 'Autre' : (m.voie ?? '')}
                              onChange={(e) => {
                                if (e.target.value === 'Autre') {
                                  setVoieAutre((x) => ({ ...x, [cle]: true }));
                                  majMed(i, { voie: null });
                                } else {
                                  setVoieAutre((x) => ({ ...x, [cle]: false }));
                                  majMed(i, { voie: e.target.value || null });
                                }
                              }}
                            >
                              <option value="">—</option>
                              {VOIES.map((o) => (
                                <option key={o}>{o}</option>
                              ))}
                              <option value="Autre">Autre</option>
                            </select>
                            {estAutre && (
                              <input
                                value={m.voie ?? ''}
                                onChange={(e) => majMed(i, { voie: e.target.value || null })}
                                placeholder="Précisez la voie…"
                                maxLength={191}
                              />
                            )}
                          </label>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {/* 4. Documents / Fichiers joints */}
          {onglet === 'fichiers' && (
            <>
              <p className={s.note}>Formats acceptés : PDF, JPG, PNG, DOC, DOCX (10 Mo maximum par fichier).</p>
              <div className={s.ajoutFichier}>
                <input
                  value={libellePiece}
                  onChange={(e) => setLibellePiece(e.target.value)}
                  placeholder="Libellé du document (ex. : Résultat NFS, Radio thorax…)"
                  maxLength={191}
                />
                <label className={s.choixFichier}>
                  <FaPaperclip aria-hidden="true" /> Choisir un fichier
                  <input ref={champFichier} type="file" accept={FORMATS} onChange={(e) => ajouterFichier(e.target.files?.[0])} />
                </label>
              </div>
              {pieces.length === 0 ? (
                <p className={s.note}>Aucun fichier sélectionné pour l’instant.</p>
              ) : (
                <ul className={s.listePieces}>
                  {pieces.map((p, i) => {
                    const Icone = iconeDoc(p.fichier.type);
                    return (
                      <li key={`${p.libelle}-${i}`}>
                        <Icone aria-hidden="true" />
                        <span>
                          <strong>{p.libelle}</strong>
                          <small>
                            {p.fichier.name} · {taille(p.fichier.size)}
                          </small>
                        </span>
                        <button type="button" className={s.retirer} onClick={() => setPieces((x) => x.filter((_, j) => j !== i))} aria-label={`Retirer ${p.libelle}`}>
                          <FaTrashAlt />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>

        <footer className={s.pied}>
          <span className={s.note}>
            {totalAjouts === 0 ? 'Rien à enregistrer pour l’instant' : `${totalAjouts} élément${totalAjouts > 1 ? 's' : ''} prêt${totalAjouts > 1 ? 's' : ''} à enregistrer`}
          </span>
          <div className={s.piedActions}>
            <button type="button" className={c.secondaire} onClick={onFermer} disabled={envoi}>
              Annuler
            </button>
            <button type="button" className={c.principal} onClick={() => void enregistrer()} disabled={envoi || totalAjouts === 0}>
              <FaCheck aria-hidden="true" /> {envoi ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
