import { useEffect, useState } from 'react';
import { FaExclamationTriangle, FaIdCard, FaPhoneAlt, FaShieldAlt, FaTimes, FaUserMd } from 'react-icons/fa';
import { messageErreur } from '../../services/alertes';
import type { PersonnelConsultant } from '../../types';
import s from './VerificationPersonnel.module.css';

interface Props {
  ouvert: boolean;
  titre?: string;
  description?: string;
  onVerifier: (identite: PersonnelConsultant) => Promise<unknown>;
  onValide: (identite: PersonnelConsultant) => void;
  onFermer: () => void;
}

/**
 * Pop-up de vérification d'identité pour les comptes de service.
 * Exige le matricule, le contact (10 chiffres) et les nom & prénoms du personnel qui a réalisé la consultation.
 * Le backend autorise l'action si au moins 2 des 3 informations correspondent.
 */
export default function VerificationPersonnel({
  ouvert,
  titre = 'Vérification du personnel',
  description = 'Compte de service : veuillez renseigner votre matricule, votre contact et vos nom & prénoms pour confirmer que vous êtes bien le personnel ayant réalisé cette consultation.',
  onVerifier,
  onValide,
  onFermer,
}: Props) {
  const [matricule, setMatricule] = useState('');
  const [contact, setContact] = useState('');
  const [nomPrenoms, setNomPrenoms] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    if (!ouvert) return;
    setMatricule('');
    setContact('');
    setNomPrenoms('');
    setErreur(null);
    setEnvoi(false);
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const surEchap = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !envoi) onFermer();
    };
    window.addEventListener('keydown', surEchap);
    return () => window.removeEventListener('keydown', surEchap);
  }, [ouvert, envoi, onFermer]);

  if (!ouvert) return null;

  const soumettre = async (e: React.FormEvent) => {
    e.preventDefault();
    setErreur(null);
    const m = matricule.trim();
    const c = contact.replace(/\D/g, '');
    const n = nomPrenoms.trim();

    if (!m) {
      setErreur('Veuillez renseigner votre matricule.');
      return;
    }
    if (c.length !== 10) {
      setErreur('Le contact doit contenir exactement 10 chiffres.');
      return;
    }
    if (n.length < 3) {
      setErreur('Veuillez renseigner vos nom et prénoms (3 caractères minimum).');
      return;
    }

    const identite: PersonnelConsultant = { matricule: m, contact: c, nomPrenoms: n };
    setEnvoi(true);
    try {
      await onVerifier(identite);
      onValide(identite);
    } catch (err) {
      setErreur(messageErreur(err));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className={s.fond} role="dialog" aria-modal="true" aria-labelledby="verif-personnel-titre" onClick={() => !envoi && onFermer()}>
      <div className={s.boite} onClick={(e) => e.stopPropagation()}>
        <header className={s.entete}>
          <div className={s.enteteTitre}>
            <span className={s.icone} aria-hidden="true">
              <FaShieldAlt />
            </span>
            <div>
              <h2 id="verif-personnel-titre">{titre}</h2>
              <p>Contrôle d’accès · Compte de service</p>
            </div>
          </div>
          <button type="button" className={s.fermer} onClick={onFermer} disabled={envoi} aria-label="Fermer">
            <FaTimes />
          </button>
        </header>

        <form onSubmit={soumettre} className={s.corps}>
          <p className={s.description}>{description}</p>

          {erreur && (
            <div className={s.erreur} role="alert">
              <FaExclamationTriangle aria-hidden="true" />
              <span>{erreur}</span>
            </div>
          )}

          <label className={s.champ}>
            <span>
              <FaIdCard aria-hidden="true" /> Matricule *
            </span>
            <input
              type="text"
              value={matricule}
              onChange={(e) => setMatricule(e.target.value)}
              placeholder="Ex. : INF-00142 ou MED-0045"
              maxLength={50}
              autoFocus
              disabled={envoi}
              required
            />
          </label>

          <label className={s.champ}>
            <span>
              <FaPhoneAlt aria-hidden="true" /> Contact (10 chiffres) *
            </span>
            <input
              type="tel"
              inputMode="numeric"
              value={contact}
              onChange={(e) => setContact(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="0700000000"
              maxLength={10}
              disabled={envoi}
              required
            />
          </label>

          <label className={s.champ}>
            <span>
              <FaUserMd aria-hidden="true" /> Nom et prénoms *
            </span>
            <input
              type="text"
              value={nomPrenoms}
              onChange={(e) => setNomPrenoms(e.target.value)}
              placeholder="Ex. : KOUASSI Yao Jean"
              maxLength={191}
              disabled={envoi}
              required
            />
          </label>

          <footer className={s.actions}>
            <button type="button" className={s.annuler} onClick={onFermer} disabled={envoi}>
              Annuler
            </button>
            <button type="submit" className={s.valider} disabled={envoi}>
              {envoi ? 'Vérification…' : 'Vérifier et continuer'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
