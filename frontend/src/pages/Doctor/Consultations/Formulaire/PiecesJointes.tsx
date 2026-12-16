import { useEffect, useRef, useState } from 'react';
import { FaDownload, FaEye, FaFileAlt, FaFileImage, FaFilePdf, FaPaperclip, FaPlus, FaTimes, FaTrashAlt } from 'react-icons/fa';
import { alerte, messageErreur } from '../../../../services/alertes';
import type { ApiFormulaireConsultation } from '../../../../services/api';
import { useEspaceConsultation } from './espace';
import type { DocumentReference, PersonnelConsultant } from '../../../../types';
import s from './FormulaireConsultation.module.css';

export const FORMATS = '.pdf,.jpg,.jpeg,.png,.doc,.docx';
const MAX = 10 * 1024 * 1024;

export interface PieceEnAttente {
  libelle: string;
  fichier: File;
}

const taille = (o: number) => (o < 1024 * 1024 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1024 / 1024).toFixed(1)} Mo`);
const icone = (type: string) => (type.includes('pdf') ? FaFilePdf : type.startsWith('image/') ? FaFileImage : FaFileAlt);

/** Libellé par défaut : nom du fichier sans son extension */
const libelleParDefaut = (f: File) => f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 191) || 'Document';

/**
 * Saisie d'un document : libellé + fichier.
 * Choisir le fichier l'AJOUTE AUSSITÔT (libellé saisi, sinon le nom du fichier) : un fichier choisi n'est plus perdu
 * parce qu'on a oublié de cliquer sur « Joindre ».
 */
function AjoutPiece({ onAjout, enCours, compact }: { onAjout: (p: PieceEnAttente) => void | Promise<void>; enCours?: boolean; compact?: boolean }) {
  const [libelle, setLibelle] = useState('');
  const [fichier, setFichier] = useState<File | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  const ajouter = async (f: File | null = fichier) => {
    if (!f) {
      alerte.attention('Choisissez le fichier à joindre.');
      return;
    }
    if (f.size > MAX) {
      alerte.attention(`« ${f.name} » dépasse 10 Mo.`);
      if (champ.current) champ.current.value = '';
      setFichier(null);
      return;
    }
    await onAjout({ libelle: libelle.trim() || libelleParDefaut(f), fichier: f });
    setLibelle('');
    setFichier(null);
    if (champ.current) champ.current.value = '';
  };

  return (
    <div className={`${s.ajoutPiece} ${compact ? s.ajoutPieceCompact : ''}`}>
      <input value={libelle} onChange={(e) => setLibelle(e.target.value)} placeholder="Libellé du document (ex. : Résultat NFS)" aria-label="Libellé du document" maxLength={191} />
      <label className={s.choixFichier}>
        <FaPaperclip aria-hidden="true" />
        <span>{fichier ? fichier.name : 'Choisir un fichier'}</span>
        <input
          ref={champ}
          type="file"
          accept={FORMATS}
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFichier(f);
            if (f) void ajouter(f);
          }}
        />
      </label>
      <button type="button" className={s.boutonAjout} onClick={() => void ajouter()} disabled={enCours}>
        <FaPlus aria-hidden="true" /> {enCours ? 'Envoi…' : 'Joindre'}
      </button>
    </div>
  );
}

/** Étape 4 : documents préparés avant l'enregistrement (envoyés juste après) */
export function PiecesAJoindre({
  pieces,
  onChange,
  compact,
  facultatif,
}: {
  pieces: PieceEnAttente[];
  onChange: (p: PieceEnAttente[]) => void;
  compact?: boolean;
  /** Documents facultatifs (ex. résultat de l'expert) */
  facultatif?: boolean;
}) {
  // compact : dans une colonne (télé-expertise en interne), sans cadre
  return (
    <div className={compact ? s.piecesCompact : s.hospBloc}>
      <h3 className={s.sousTitre}>
        <FaPaperclip aria-hidden="true" /> {compact ? 'Documents' : facultatif ? 'Documents joints' : 'Documents à partager'} {!facultatif && <em className={s.requis}>*</em>}
        {compact && facultatif && <small className={s.facultatif}>(facultatif)</small>}
        {!compact && <small className={s.facultatif}>PDF, image ou Word, 10 Mo maximum</small>}
      </h3>
      <AjoutPiece compact={compact} onAjout={(p) => onChange([...pieces, p])} />
      {pieces.length > 0 && (
        <ul className={s.pieces}>
          {pieces.map((p, i) => {
            const Icone = icone(p.fichier.type);
            return (
              <li key={`${p.libelle}-${i}`}>
                <Icone aria-hidden="true" />
                <span>
                  <strong>{p.libelle}</strong>
                  <small>
                    {p.fichier.name} · {taille(p.fichier.size)}
                  </small>
                </span>
                <button type="button" className={s.retirer} onClick={() => onChange(pieces.filter((_, j) => j !== i))} aria-label={`Retirer ${p.libelle}`}>
                  <FaTrashAlt />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Envoi groupé des documents d'une consultation référée */
export async function envoyerPieces(
  api: ApiFormulaireConsultation,
  consultationId: number,
  pieces: PieceEnAttente[],
  identite?: PersonnelConsultant | null,
) {
  const fd = new FormData();
  pieces.forEach((p) => {
    fd.append('fichiers', p.fichier);
    fd.append('libelles', p.libelle);
  });
  return api.references.ajouter(consultationId, fd, identite);
}

/** Fiche : documents de la référence (télécharger, retirer, en ajouter) */
export function DocumentsReference({
  consultationId,
  documents,
  onChange,
  onVerifierAvantAction,
}: {
  consultationId: number;
  documents: DocumentReference[];
  onChange: (d: DocumentReference[]) => void;
  /** Compte de service : demande la vérification d'identité avant d'ajouter ou retirer un document */
  onVerifierAvantAction?: (titre: string, action: (identite: PersonnelConsultant | null) => void | Promise<void>) => void;
}) {
  const [envoi, setEnvoi] = useState(false);
  const { api } = useEspaceConsultation();

  const executerAjout = async (p: PieceEnAttente, identite: PersonnelConsultant | null) => {
    setEnvoi(true);
    try {
      const r = await envoyerPieces(api, consultationId, [p], identite);
      onChange(r.documents);
      alerte.succes(r.message);
    } catch (e) {
      alerte.echec(messageErreur(e));
      throw e;
    } finally {
      setEnvoi(false);
    }
  };

  const ajouter = async (p: PieceEnAttente) => {
    if (onVerifierAvantAction) {
      onVerifierAvantAction('Ajouter un document à la consultation', (identite) => executerAjout(p, identite));
      return;
    }
    await executerAjout(p, null);
  };

  const executerRetrait = async (d: DocumentReference, identite: PersonnelConsultant | null) => {
    if (!window.confirm(`Retirer « ${d.libelle} » de la référence ?`)) return;
    try {
      const r = await api.references.supprimer(consultationId, d.id, identite);
      onChange(documents.filter((x) => x.id !== d.id));
      alerte.succes(r.message);
    } catch (e) {
      alerte.echec(messageErreur(e));
    }
  };

  const retirer = async (d: DocumentReference) => {
    if (onVerifierAvantAction) {
      onVerifierAvantAction('Retirer un document de la consultation', (identite) => executerRetrait(d, identite));
      return;
    }
    await executerRetrait(d, null);
  };

  return (
    <div className={s.documentsFiche}>
      <span className={s.sousTitre}>
        <FaPaperclip aria-hidden="true" /> Documents de la référence
      </span>
      {documents.length === 0 ? (
        <p className={s.note}>Aucun document joint.</p>
      ) : (
        <ul className={s.pieces}>
          {documents.map((d) => {
            const Icone = icone(d.type);
            return (
              <li key={d.id}>
                <Icone aria-hidden="true" />
                <span>
                  <strong>{d.libelle}</strong>
                  <small>
                    {d.nom} · {taille(d.taille)}
                  </small>
                </span>
                <button
                  type="button"
                  className={s.telechargerPiece}
                  onClick={() => api.references.telecharger(consultationId, d.id, d.nom).catch((e) => alerte.echec(messageErreur(e)))}
                  aria-label={`Télécharger ${d.libelle}`}
                >
                  <FaDownload />
                </button>
                <button type="button" className={s.retirer} onClick={() => retirer(d)} aria-label={`Retirer ${d.libelle}`}>
                  <FaTrashAlt />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <AjoutPiece onAjout={ajouter} enCours={envoi} />
    </div>
  );
}

/** Images et documents joints par le médecin / infirmier·ère requérant : aperçu (image / PDF) et téléchargement */
export function DocumentsRequerant({
  consultationId,
  documents,
  titre = 'Documents joints par le requérant',
}: {
  consultationId: number;
  documents: DocumentReference[];
  titre?: string;
}) {
  const { api } = useEspaceConsultation();
  const [apercu, setApercu] = useState<{ doc: DocumentReference; url: string } | null>(null);
  const [chargementId, setChargementId] = useState<string | null>(null);

  useEffect(() => {
    if (!apercu) return;
    const surEchap = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        URL.revokeObjectURL(apercu.url);
        setApercu(null);
      }
    };
    window.addEventListener('keydown', surEchap);
    return () => window.removeEventListener('keydown', surEchap);
  }, [apercu]);

  if (!documents.length) return null;

  const visualisable = (t: string) => t.startsWith('image/') || t.includes('pdf');

  const ouvrirApercu = async (d: DocumentReference) => {
    setChargementId(d.id);
    try {
      const blob = await api.apercuDocumentRequerant(consultationId, d.id);
      const url = URL.createObjectURL(blob);
      setApercu((ancien) => {
        if (ancien) URL.revokeObjectURL(ancien.url);
        return { doc: d, url };
      });
    } catch (e) {
      alerte.echec(`Impossible d’afficher le document : ${messageErreur(e)}`);
    } finally {
      setChargementId(null);
    }
  };

  const fermerApercu = () => {
    if (apercu) URL.revokeObjectURL(apercu.url);
    setApercu(null);
  };

  return (
    <div className={s.documentsFiche}>
      <span className={s.sousTitre}>
        <FaPaperclip aria-hidden="true" /> {titre} ({documents.length})
      </span>
      <ul className={s.pieces}>
        {documents.map((d) => {
          const Icone = icone(d.type);
          return (
            <li key={d.id}>
              <Icone aria-hidden="true" />
              <span>
                <strong>{d.libelle}</strong>
                <small>
                  {d.nom} · {taille(d.taille)}
                </small>
              </span>
              {visualisable(d.type) && (
                <button
                  type="button"
                  className={s.telechargerPiece}
                  onClick={() => void ouvrirApercu(d)}
                  disabled={chargementId === d.id}
                  title={`Voir ${d.libelle}`}
                  aria-label={`Voir ${d.libelle}`}
                >
                  <FaEye />
                </button>
              )}
              <button
                type="button"
                className={s.telechargerPiece}
                onClick={() => api.telechargerDocumentRequerant(consultationId, d.id, d.nom).catch((e) => alerte.echec(messageErreur(e)))}
                title={`Télécharger ${d.libelle}`}
                aria-label={`Télécharger ${d.libelle}`}
              >
                <FaDownload />
              </button>
            </li>
          );
        })}
      </ul>

      {apercu && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={apercu.doc.libelle}
          onClick={fermerApercu}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1300,
            background: 'rgba(15, 23, 42, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(960px, 100%)',
              maxHeight: '90vh',
              background: '#ffffff',
              borderRadius: 14,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 16px',
                borderBottom: '1px solid #e2e8f0',
              }}
            >
              <div>
                <strong style={{ display: 'block', fontSize: '0.95rem', color: '#0f172a' }}>{apercu.doc.libelle}</strong>
                <small style={{ color: '#64748b' }}>{apercu.doc.nom}</small>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={s.boutonAjout}
                  onClick={() => api.telechargerDocumentRequerant(consultationId, apercu.doc.id, apercu.doc.nom).catch((e) => alerte.echec(messageErreur(e)))}
                >
                  <FaDownload aria-hidden="true" /> Télécharger
                </button>
                <button
                  type="button"
                  onClick={fermerApercu}
                  aria-label="Fermer l’aperçu"
                  style={{
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#334155',
                    borderRadius: 8,
                    width: 34,
                    height: 34,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <FaTimes />
                </button>
              </div>
            </div>
            <div style={{ padding: 14, overflow: 'auto', flex: 1, display: 'flex', justifyContent: 'center', background: '#f8fafc' }}>
              {apercu.doc.type.startsWith('image/') ? (
                <img src={apercu.url} alt={apercu.doc.libelle} style={{ maxWidth: '100%', maxHeight: '75vh', objectFit: 'contain', borderRadius: 8 }} />
              ) : (
                <iframe src={apercu.url} title={apercu.doc.libelle} style={{ width: '100%', height: '75vh', border: 'none', borderRadius: 8 }} />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
