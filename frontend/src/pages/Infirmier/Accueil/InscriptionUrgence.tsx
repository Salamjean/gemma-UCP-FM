import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { FaArrowLeft, FaCheck } from 'react-icons/fa';
import { Link, useNavigate } from 'react-router-dom';
import { alerte, messageErreur } from '../../../services/alertes';
import { apiAgent, type EspaceAgent } from '../../../services/api';
import c from '../../../styles/espace.module.css';
import type { OptionsAccueilInfirmier } from '../../../types';
import { calculerAgeDepuisDate, calculerDateDepuisAge, ouvrirConsultation, type UniteAge } from './InscrirePatient';
import s from './Accueil.module.css';

/** Valeurs par défaut des champs obligatoires non demandés en urgence (modifiables ensuite dans la fiche du patient) */
const PAYS = "Côte d'Ivoire";
const SITUATION_PAR_DEFAUT = 'celibataire';
const PIECE_PAR_DEFAUT = 'Aucune';

/**
 * INFIRMIER / MÉDECIN > INSCRIPTION D'URGENCE
 * Une seule page : les informations obligatoires du patient (nom, prénom, sexe, date ou âge, téléphone) + N° CMU facultatif.
 * Comme « Consulter » : après l'enregistrement, la consultation s'ouvre directement dans le service de l'agent connecté.
 * Même enregistrement que l'inscription complète (POST patients) :
 * situation matrimoniale « Célibataire » et pièce « Aucune » par défaut, le reste se complète plus tard dans la fiche.
 */
export default function InscriptionUrgence({ espace = 'infirmier' }: { espace?: EspaceAgent } = {}) {
  const source = apiAgent(espace);
  const base = espace === 'medecin' ? '/medecin' : '/infirmier';
  const navigate = useNavigate();
  const [options, setOptions] = useState<OptionsAccueilInfirmier | null>(null);
  const [verifier, setVerifier] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const [vihSida, setVihSida] = useState(false);
  const [idPvvih, setIdPvvih] = useState('');
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [genre, setGenre] = useState<'masculin' | 'feminin' | ''>('');
  const [dateNaissance, setDateNaissance] = useState('');
  const [age, setAge] = useState('');
  const [uniteAge, setUniteAge] = useState<UniteAge>('ans');
  const [telephone, setTelephone] = useState('');
  const [telephonePartage, setTelephonePartage] = useState(false);
  const [numCmu, setNumCmu] = useState('');

  useEffect(() => {
    source.patients
      .optionsAccueil()
      .then(setOptions)
      .catch((e) => alerte.echec(`Impossible de charger le formulaire : ${messageErreur(e)}`));
  }, []);

  const saisirAge = (v: string) => {
    const a = v.replace(/\D/g, '').slice(0, 3);
    setAge(a);
    setDateNaissance(calculerDateDepuisAge(a, uniteAge));
  };
  const changerUniteAge = (u: UniteAge) => {
    setUniteAge(u);
    if (age !== '') setDateNaissance(calculerDateDepuisAge(age, u));
  };
  const saisirDate = (v: string) => {
    setDateNaissance(v);
    const res = calculerAgeDepuisDate(v);
    setAge(res.age);
    setUniteAge(res.unite);
  };
  const formatPvvih = (v: string, precedent: string) => {
    const brut = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const effacement = v.length < precedent.length;
    const net = effacement && precedent.endsWith('/') && v === precedent.slice(0, -1) ? brut.slice(0, -1) : brut;
    const b1 = net.slice(0, 4);
    const b2 = net.slice(4, 5);
    const b3 = net.slice(5, 7);
    const b4 = net.slice(7, 13);
    let out = b1;
    if (b1.length === 4 && (!effacement || b2.length > 0)) out += '/';
    out += b2;
    if (b2.length === 1 && (!effacement || b3.length > 0)) out += '/';
    out += b3;
    if (b3.length === 2 && (!effacement || b4.length > 0)) out += '/';
    out += b4;
    return out;
  };
  const regexPvvih = /^[A-Z0-9]+\/[A-Z0-9]+\/[A-Z0-9]+\/[A-Z0-9]+$/;
  const tel = (v: string) => v.replace(/\D/g, '').slice(0, 10);

  const erreurs: Record<string, { message: string; ko: boolean }> = {
    idPvvih: {
      message: !idPvvih.trim()
        ? "L'ID PVVIH est obligatoire."
        : "Format d'ID PVVIH invalide (ex. 0000/X/00/000).",
      ko: vihSida && !regexPvvih.test(idPvvih.trim().toUpperCase()),
    },
    nom: { message: 'Le nom est obligatoire.', ko: !vihSida && !nom.trim() },
    prenom: { message: 'Le prénom est obligatoire.', ko: !vihSida && !prenom.trim() },
    genre: { message: 'Choisissez le sexe du patient.', ko: !genre },
    dateNaissance: { message: 'La date de naissance ou l’âge est obligatoire.', ko: !dateNaissance },
    telephone: { message: 'Le téléphone doit contenir 10 chiffres.', ko: !/^\d{10}$/.test(telephone) },
  };
  const ko = (k: string) => verifier && erreurs[k].ko;

  const soumettre = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setVerifier(true);
    const e = Object.values(erreurs).find((x) => x.ko);
    if (e) return void alerte.echec(e.message);
    setEnvoi(true);
    try {
      const r = await source.patients.inscrire({
        urgence: true,
        vihSida: vihSida || undefined,
        idPvvih: vihSida ? idPvvih.trim().toUpperCase() : undefined,
        nom: vihSida ? undefined : nom.trim(),
        prenom: vihSida ? undefined : prenom.trim(),
        genre: genre as 'masculin' | 'feminin',
        dateNaissance,
        pays: PAYS,
        situationMatrimoniale: SITUATION_PAR_DEFAUT,
        telephone,
        telephonePartage: telephonePartage || undefined,
        typePiece: PIECE_PAR_DEFAUT,
        numCmu: numCmu.trim() || undefined,
      });
      // Comme « Consulter » : consultation du jour dans le service de l'agent, puis formulaire de consultation
      try {
        const cons = await source.patients.consulter(r.patientId);
        alerte.succes(`${r.message} La consultation est ouverte.`);
        navigate(ouvrirConsultation(espace, cons.consultationId), { state: { annulable: cons.nouvelle ?? !cons.message.startsWith('Reprise') } });
      } catch (err) {
        alerte.echec(`Patient inscrit (${r.codePatient}), mais la consultation n’a pas pu être ouverte : ${messageErreur(err)}`);
        navigate(`${base}/patients/${espace === 'medecin' ? 'affecter' : 'rechercher'}`);
      }
    } catch (err) {
      alerte.echec(messageErreur(err));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className={c.page}>
      <header className={c.entete}>
        <div>
          <p className={c.surtitre}>Accueil · Urgence</p>
          <h1 className={c.titre}>Inscription d'urgence</h1>
        </div>
        <div className={c.boutons}>
          <Link to={`${base}/patients/inscrire`} className={c.secondaire}>
            <FaArrowLeft aria-hidden="true" /> Type d'inscription
          </Link>
        </div>
      </header>

      <form className={c.bloc} onSubmit={soumettre} noValidate>
        {!options ? (
          <p className={c.vide}>Chargement du formulaire…</p>
        ) : (
          <>
            <p className={s.sousTitre}>Patient — informations obligatoires</p>
            <div className={s.grille}>
              <div className={`${s.large} ${vihSida ? s.ligneVih : ''}`}>
                <label className={`${s.interrupteur} ${vihSida ? s.interrupteurActif : ''}`}>
                  <input
                    type="checkbox"
                    checked={vihSida}
                    onChange={(e) => {
                      const actif = e.target.checked;
                      setVihSida(actif);
                      if (actif) {
                        setNom('');
                        setPrenom('');
                      } else {
                        setIdPvvih('');
                      }
                    }}
                  />
                  <span className={s.interrupteurPiste} aria-hidden="true" />
                  <span>
                    <strong>Patient suivi pour le VIH/SIDA (dossier anonyme)</strong>
                    <small>Si activé, le nom et les prénoms ne sont pas demandés.</small>
                  </span>
                </label>
                {vihSida && (
                  <div className={`${s.champ} ${ko('idPvvih') ? s.invalide : ''}`}>
                    <label htmlFor="u-id-pvvih">
                      ID PVVIH <span className={s.requis}>*</span>
                    </label>
                    <input
                      id="u-id-pvvih"
                      maxLength={100}
                      placeholder="Ex. 0000/X/00/000"
                      value={idPvvih}
                      onChange={(e) => setIdPvvih((prev) => formatPvvih(e.target.value, prev))}
                      autoFocus
                    />
                  </div>
                )}
              </div>
              {!vihSida && (
                <>
                  <div className={`${s.champ} ${ko('nom') ? s.invalide : ''}`}>
                    <label htmlFor="u-nom">
                      Nom <span className={s.requis}>*</span>
                    </label>
                    <input id="u-nom" maxLength={191} placeholder="Ex. KOUASSI" value={nom} onChange={(e) => setNom(e.target.value)} autoFocus />
                  </div>
                  <div className={`${s.champ} ${ko('prenom') ? s.invalide : ''}`}>
                    <label htmlFor="u-prenom">
                      Prénom(s) <span className={s.requis}>*</span>
                    </label>
                    <input id="u-prenom" maxLength={191} placeholder="Ex. Aya Marie" value={prenom} onChange={(e) => setPrenom(e.target.value)} />
                  </div>
                </>
              )}
              <div className={`${s.champ} ${ko('genre') ? s.invalide : ''}`}>
                <span className={s.etiquette}>
                  Sexe <span className={s.requis}>*</span>
                </span>
                <div className={s.choix} role="radiogroup" aria-label="Sexe">
                  {(['masculin', 'feminin'] as const).map((g) => (
                    <button key={g} type="button" role="radio" aria-checked={genre === g} className={`${s.option} ${genre === g ? s.optionActive : ''}`} onClick={() => setGenre(g)}>
                      {g === 'masculin' ? 'Masculin' : 'Féminin'}
                    </button>
                  ))}
                </div>
              </div>
              <div className={`${s.champ} ${ko('dateNaissance') ? s.invalide : ''}`}>
                <label htmlFor="u-naissance">
                  Date de naissance ou âge <span className={s.requis}>*</span>
                </label>
                <div className={s.dateAge}>
                  <input id="u-naissance" type="date" max={new Date().toISOString().slice(0, 10)} value={dateNaissance} onChange={(e) => saisirDate(e.target.value)} />
                  <span className={s.age} title="Âge si la date de naissance est inconnue (en ans, mois ou jours)">
                    <input inputMode="numeric" placeholder="Âge" value={age} onChange={(e) => saisirAge(e.target.value)} aria-label="Âge du patient (si la date de naissance est inconnue)" />
                    <select value={uniteAge} onChange={(e) => changerUniteAge(e.target.value as UniteAge)} aria-label="Unité de l'âge">
                      <option value="ans">ans</option>
                      <option value="mois">mois</option>
                      <option value="jours">jours</option>
                    </select>
                  </span>
                </div>
              </div>
              <div className={`${s.champ} ${ko('telephone') ? s.invalide : ''}`}>
                <div className={s.labelAvecCase}>
                  <label htmlFor="u-tel">
                    Téléphone <span className={s.requis}>*</span>
                  </label>
                  <label className={s.caseInline} title="Cocher si l'enfant utilise le numéro d'un parent déjà enregistré">
                    <input type="checkbox" checked={telephonePartage} onChange={(e) => setTelephonePartage(e.target.checked)} />
                    <span>N° parent / existant</span>
                  </label>
                </div>
                <input id="u-tel" inputMode="numeric" placeholder="0700000000" value={telephone} onChange={(e) => setTelephone(tel(e.target.value))} />
              </div>
              <div className={s.champ}>
                <label htmlFor="u-cmu">
                  N° CMU <span className={s.facultatif}>(facultatif)</span>
                </label>
                <input id="u-cmu" maxLength={191} value={numCmu} onChange={(e) => setNumCmu(e.target.value)} />
              </div>
            </div>

            <p className={s.aide}>Situation matrimoniale « Célibataire » et pièce d'identité « Aucune » par défaut : le reste du dossier se complète plus tard depuis la fiche du patient.</p>
          </>
        )}

        <footer className={s.pied}>
          <Link to={base} className={c.secondaire}>
            Annuler
          </Link>
          <motion.button type="submit" className={c.principal} whileTap={{ scale: 0.97 }} disabled={envoi || !options}>
            {envoi ? (
              'Enregistrement…'
            ) : (
              <>
                <FaCheck aria-hidden="true" /> Inscrire et consulter
              </>
            )}
          </motion.button>
        </footer>
      </form>
    </div>
  );
}
