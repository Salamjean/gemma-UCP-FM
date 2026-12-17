import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { FaArrowLeft, FaArrowRight, FaCheck, FaClipboardCheck, FaIdCard, FaUser } from 'react-icons/fa';
import { Link, useNavigate } from 'react-router-dom';
import SelectRecherche from '../../../components/SelectRecherche';
import { alerte, messageErreur } from '../../../services/alertes';
import { apiAgent, type EspaceAgent } from '../../../services/api';
import c from '../../../styles/espace.module.css';
import type { OptionsAccueilInfirmier } from '../../../types';
import s from './Accueil.module.css';

const ETAPES = [
  { titre: 'Identité', icone: FaUser },
  { titre: 'Contacts & pièce', icone: FaIdCard },
  { titre: 'Récapitulatif', icone: FaClipboardCheck },
];

const SITUATIONS = [
  { id: 'celibataire', libelle: 'Célibataire' },
  { id: 'marie', libelle: 'Marié(e)' },
  { id: 'concubinage', libelle: 'Concubinage' },
  { id: 'divorce', libelle: 'Divorcé(e)' },
  { id: 'veuf', libelle: 'Veuf / veuve' },
];
const PIECES = ['CNI', 'Passeport', 'Attestation', 'Permis de conduire', 'Carte consulaire', 'Extrait de naissance', 'Carnet de naissance', 'Aucune'];

/**
 * INFIRMIER > INSCRIRE UN NOUVEAU PATIENT (bouton du tableau de bord)
 * Repris du formulaire du secrétariat Laravel (Secretariat\PatientController@addPatient), en 3 étapes :
 *   1. identité  2. contacts & pièce  3. récapitulatif
 * Comme « Vérifier / Rechercher » → « Consulter » : après l'enregistrement, la consultation du jour est ouverte
 * dans le service de l'agent connecté, à son nom, et il arrive directement sur le formulaire de consultation.
 */
export const ouvrirConsultation = (espace: EspaceAgent, consultationId: number) =>
  espace === 'medecin' ? `/medecin/consultations/${consultationId}` : `/infirmier/consultations/medicale/${consultationId}`;

export type UniteAge = 'ans' | 'mois' | 'jours';

const p2 = (x: number) => String(x).padStart(2, '0');
const dateIso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

/** Calcule une date de naissance ISO (« AAAA-MM-JJ ») à partir d'un âge saisi en ans, mois ou jours */
export function calculerDateDepuisAge(valeur: string, unite: UniteAge): string {
  if (valeur === '') return '';
  const n = Number(valeur);
  if (Number.isNaN(n) || n < 0) return '';
  const auj = new Date();
  if (unite === 'ans') {
    if (n > 130) return '';
    return n === 0 ? dateIso(auj) : `${auj.getFullYear() - n}-01-01`;
  }
  if (unite === 'mois') {
    if (n > 120) return '';
    return dateIso(new Date(auj.getFullYear(), auj.getMonth() - n, Math.min(auj.getDate(), 28)));
  }
  if (n > 365) return '';
  return dateIso(new Date(auj.getFullYear(), auj.getMonth(), auj.getDate() - n));
}

/** Déduit l'âge et l'unité la plus adaptée (ans, mois ou jours) à partir d'une date ISO */
export function calculerAgeDepuisDate(iso: string): { age: string; unite: UniteAge } {
  if (!iso) return { age: '', unite: 'ans' };
  const n = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(n.getTime())) return { age: '', unite: 'ans' };
  const auj = new Date();
  let annees = auj.getFullYear() - n.getFullYear();
  if (auj.getMonth() < n.getMonth() || (auj.getMonth() === n.getMonth() && auj.getDate() < n.getDate())) annees--;
  if (annees >= 1) return { age: String(annees), unite: 'ans' };
  let mois = (auj.getFullYear() - n.getFullYear()) * 12 + (auj.getMonth() - n.getMonth());
  if (auj.getDate() < n.getDate()) mois--;
  if (mois >= 1) return { age: String(mois), unite: 'mois' };
  const jours = Math.floor((new Date(auj.getFullYear(), auj.getMonth(), auj.getDate()).getTime() - n.getTime()) / 86_400_000);
  return jours >= 0 ? { age: String(jours), unite: 'jours' } : { age: '', unite: 'ans' };
}

/** Format 4-5 / 1-2 / 1-2 / 4-5 alphanumérique (ex. 00000/XX/00/00000) : utilisé pour ID PVVIH et Code dépistage client */
export const REGEX_CODE_5225 = /^[A-Z0-9]{4,5}\/[A-Z0-9]{1,2}\/[A-Z0-9]{1,2}\/[A-Z0-9]{4,5}$/;

export function formaterCode5225(v: string, precedent: string): string {
  const MAX = [5, 2, 2, 5] as const;
  const effacement = v.length < precedent.length;
  const propre = v.toUpperCase().replace(/[^A-Z0-9/]/g, '');

  const segmentsBruts = propre.split('/');
  const blocs: string[] = [''];

  for (let i = 0; i < segmentsBruts.length; i++) {
    let seg = segmentsBruts[i];
    let idx = blocs.length - 1;
    while (seg.length > 0 && idx < MAX.length) {
      const cap = MAX[idx] - blocs[idx].length;
      if (cap > 0) {
        blocs[idx] += seg.slice(0, cap);
        seg = seg.slice(cap);
      }
      if (seg.length > 0 && idx < MAX.length - 1) {
        blocs.push('');
        idx++;
      } else {
        break;
      }
    }
    if (i < segmentsBruts.length - 1 && blocs.length < MAX.length && blocs[blocs.length - 1].length > 0) {
      blocs.push('');
    }
  }

  let out = blocs.join('/');
  const dernier = blocs.length - 1;
  if (!effacement && dernier < MAX.length - 1 && blocs[dernier].length === MAX[dernier]) {
    out += '/';
  }
  return out;
}

/**
 */
export default function InscrirePatient({ espace = 'infirmier' }: { espace?: EspaceAgent } = {}) {
  const source = apiAgent(espace);
  /** Racine des liens : /infirmier ou /medecin */
  const base = espace === 'medecin' ? '/medecin' : '/infirmier';
  const navigate = useNavigate();
  const [options, setOptions] = useState<OptionsAccueilInfirmier | null>(null);
  const [etape, setEtape] = useState(1);
  const [verifiees, setVerifiees] = useState<number[]>([]);
  const [envoi, setEnvoi] = useState(false);

  // Étape 1
  const [vihSida, setVihSida] = useState(false);
  const [idPvvih, setIdPvvih] = useState('');
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [genre, setGenre] = useState<'masculin' | 'feminin' | ''>('');
  const [dateNaissance, setDateNaissance] = useState('');
  const [lieuNaissance, setLieuNaissance] = useState<number | null>(null);
  const [lieuNaissanceLibre, setLieuNaissanceLibre] = useState('');
  const pays = "Côte d'Ivoire"; // champ grisé (non modifiable)
  const [situation, setSituation] = useState(''); // aucune sélection par défaut (facultatif)
  const [profession, setProfession] = useState('');
  /** Âge saisi quand la date de naissance est inconnue (en ans, mois ou jours) */
  const [age, setAge] = useState('');
  const [uniteAge, setUniteAge] = useState<UniteAge>('ans');

  const saisirAge = (v: string) => {
    const a = v.replace(/\D/g, '').slice(0, 3);
    setAge(a);
    setDateNaissance(calculerDateDepuisAge(a, uniteAge));
  };
  const changerUniteAge = (u: UniteAge) => {
    setUniteAge(u);
    if (age !== '') setDateNaissance(calculerDateDepuisAge(age, u));
  };
  /** Date → âge + unité affichés à côté */
  const saisirDate = (v: string) => {
    setDateNaissance(v);
    const res = calculerAgeDepuisDate(v);
    setAge(res.age);
    setUniteAge(res.unite);
  };
  // Étape 2
  const [telephone, setTelephone] = useState('');
  const [telephonePartage, setTelephonePartage] = useState(false);
  const [contact2, setContact2] = useState('');
  const [email, setEmail] = useState('');
  const [residence, setResidence] = useState<number | null>(null);
  const [residenceLibre, setResidenceLibre] = useState('');
  const [adresse, setAdresse] = useState('');
  const [typePiece, setTypePiece] = useState('CNI');
  const [numeroIdentite, setNumeroIdentite] = useState('');
  const [numCmu, setNumCmu] = useState('');
  const [urgenceNom, setUrgenceNom] = useState('');
  const [urgenceTelephone, setUrgenceTelephone] = useState('');
  const [urgenceLien, setUrgenceLien] = useState('');

  useEffect(() => {
    source.patients
      .optionsAccueil()
      .then(setOptions)
      .catch((e) => alerte.echec(`Impossible de charger le formulaire : ${messageErreur(e)}`));
  }, []);

  const tel = (v: string) => v.replace(/\D/g, '').slice(0, 10);
  const erreurs: Record<string, { etape: number; message: string; ko: boolean }> = {
    idPvvih: {
      etape: 1,
      message: !idPvvih.trim()
        ? "L'ID PVVIH est obligatoire."
        : "Format d'ID PVVIH invalide (4 à 5 car. / 1 à 2 car. / 1 à 2 car. / 4 à 5 car.).",
      ko: vihSida && !REGEX_CODE_5225.test(idPvvih.trim().toUpperCase()),
    },
    nom: { etape: 1, message: 'Le nom est obligatoire.', ko: !vihSida && !nom.trim() },
    prenom: { etape: 1, message: 'Le prénom est obligatoire.', ko: !vihSida && !prenom.trim() },
    genre: { etape: 1, message: 'Choisissez le sexe du patient.', ko: !genre },
    dateNaissance: { etape: 1, message: 'La date de naissance est obligatoire.', ko: !dateNaissance },
    telephone: { etape: 2, message: 'Le téléphone doit contenir 10 chiffres.', ko: !/^\d{10}$/.test(telephone) },
    contact2: { etape: 2, message: 'Le 2e contact doit contenir 10 chiffres.', ko: !!contact2 && !/^\d{10}$/.test(contact2) },
    email: { etape: 2, message: 'Adresse email invalide.', ko: !!email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) },
    urgenceTelephone: { etape: 2, message: 'Le téléphone de la personne à prévenir doit contenir 10 chiffres.', ko: !!urgenceTelephone && !/^\d{10}$/.test(urgenceTelephone) },
  };
  const ko = (k: string) => verifiees.includes(erreurs[k].etape) && erreurs[k].ko;
  const premiereErreur = (etapes: number[]) => Object.values(erreurs).find((e) => e.ko && etapes.includes(e.etape));

  const allerA = (n: number) => {
    if (n > etape) {
      const avant = Array.from({ length: n - 1 }, (_, i) => i + 1);
      setVerifiees((v) => [...new Set([...v, ...avant])]);
      const e = premiereErreur(avant);
      if (e) {
        setEtape(e.etape);
        return void alerte.echec(e.message);
      }
    }
    setEtape(n);
  };

  const soumettre = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (etape < 3) return allerA(etape + 1);
    setVerifiees([1, 2, 3]);
    const e = premiereErreur([1, 2, 3]);
    if (e) {
      setEtape(e.etape);
      return void alerte.echec(e.message);
    }
    setEnvoi(true);
    try {
      const r = await source.patients.inscrire({
        vihSida: vihSida || undefined,
        idPvvih: vihSida ? idPvvih.trim().toUpperCase() : undefined,
        nom: vihSida ? undefined : nom.trim(),
        prenom: vihSida ? undefined : prenom.trim(),
        genre: genre as 'masculin' | 'feminin',
        dateNaissance,
        lieuNaissance: lieuNaissance ?? undefined,
        lieuNaissanceLibre: !lieuNaissance && lieuNaissanceLibre.trim() ? lieuNaissanceLibre.trim() : undefined,
        residence: residence ?? undefined,
        residenceLibre: !residence && residenceLibre.trim() ? residenceLibre.trim() : undefined,
        pays: pays.trim(),
        situationMatrimoniale: situation || undefined,
        telephone,
        telephonePartage: telephonePartage || undefined,
        contact2: contact2 || undefined,
        email: email.trim() || undefined,
        typePiece,
        numeroIdentite: numeroIdentite.trim() || undefined,
        profession: profession.trim() || undefined,
        numCmu: numCmu.trim() || undefined,
        adresse: adresse.trim() || undefined,
        urgenceNom: urgenceNom.trim() || undefined,
        urgenceTelephone: urgenceTelephone || undefined,
        urgenceLien: urgenceLien.trim() || undefined,
      });
      // Comme « Consulter » : consultation du jour dans le service de l'agent, puis formulaire de consultation
      try {
        const cons = await source.patients.consulter(r.patientId);
        alerte.succes(`${r.message} La consultation est ouverte.`);
        navigate(ouvrirConsultation(espace, cons.consultationId), { state: { annulable: cons.nouvelle ?? !cons.message.startsWith('Reprise') } });
      } catch (err) {
        // Patient bien inscrit, mais consultation impossible (ex. pas de service rattaché) : on le retrouve par la recherche
        alerte.echec(`Patient inscrit (${r.codePatient}), mais la consultation n’a pas pu être ouverte : ${messageErreur(err)}`);
        navigate(`${base}/patients/${espace === 'medecin' ? 'affecter' : 'rechercher'}`);
      }
    } catch (err) {
      alerte.echec(messageErreur(err));
    } finally {
      setEnvoi(false);
    }
  };

  const localites = (options?.localites ?? []).map((l) => ({ id: l.id, name: l.nom }));

  return (
    <div className={c.page}>
      <header className={c.entete}>
        <div>
          <p className={c.surtitre}>Accueil · Nouveau patient</p>
          <h1 className={c.titre}>Inscrire un nouveau patient</h1>
        </div>
        <Link to={`${base}/patients/inscrire`} className={c.secondaire}>
          <FaArrowLeft aria-hidden="true" /> Type d'inscription
        </Link>
      </header>

      <form className={c.bloc} onSubmit={soumettre} noValidate>
        {/* --- Étapes --- */}
        <ol className={s.etapes}>
          {ETAPES.map((et, i) => {
            const n = i + 1;
            const faite = n < etape;
            return (
              <li key={et.titre} className={`${s.etape} ${n === etape ? s.etapeActive : ''} ${faite ? s.etapeFaite : ''}`}>
                <button type="button" onClick={() => allerA(n)} aria-current={n === etape ? 'step' : undefined}>
                  <span className={s.etapeNumero}>
                    {n === etape && <motion.span layoutId="etape-inscription" className={s.etapeFond} transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
                    <span className={s.etapeChiffre}>{faite ? <FaCheck aria-hidden="true" /> : <et.icone aria-hidden="true" />}</span>
                  </span>
                  <span className={s.etapeTexte}>
                    <small>Étape {n}</small>
                    {et.titre}
                  </span>
                </button>
                {n < ETAPES.length && (
                  <span className={s.etapeTrait}>
                    <motion.span initial={false} animate={{ width: faite ? '100%' : '0%' }} transition={{ duration: 0.35 }} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>

        {!options ? (
          <p className={c.vide}>Chargement du formulaire…</p>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={etape} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }}>
              {etape === 1 && (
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
                        <label htmlFor="id-pvvih">
                          ID PVVIH <span className={s.requis}>*</span>
                        </label>
                        <input
                          id="id-pvvih"
                          maxLength={17}
                          placeholder="Ex. 00000/XX/00/00000"
                          value={idPvvih}
                          onChange={(e) => setIdPvvih((prev) => formaterCode5225(e.target.value, prev))}
                          autoFocus
                        />
                      </div>
                    )}
                  </div>
                  {!vihSida && (
                    <>
                      <div className={`${s.champ} ${ko('nom') ? s.invalide : ''}`}>
                        <label htmlFor="nom">
                          Nom <span className={s.requis}>*</span>
                        </label>
                        <input id="nom" maxLength={191} placeholder="Ex. KOUASSI" value={nom} onChange={(e) => setNom(e.target.value)} autoFocus />
                      </div>
                      <div className={`${s.champ} ${ko('prenom') ? s.invalide : ''}`}>
                        <label htmlFor="prenom">
                          Prénom(s) <span className={s.requis}>*</span>
                        </label>
                        <input id="prenom" maxLength={191} placeholder="Ex. Aya Marie" value={prenom} onChange={(e) => setPrenom(e.target.value)} />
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
                    <label htmlFor="naissance">
                      Date de naissance ou âge <span className={s.requis}>*</span>
                    </label>
                    <div className={s.dateAge}>
                      <input id="naissance" type="date" max={new Date().toISOString().slice(0, 10)} value={dateNaissance} onChange={(e) => saisirDate(e.target.value)} />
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
                  <div className={s.champ}>
                    <label htmlFor="lieu">
                      Lieu de naissance <span className={s.facultatif}>(facultatif)</span>
                    </label>
                    <SelectRecherche
                      id="lieu"
                      options={localites}
                      value={lieuNaissance}
                      onChange={setLieuNaissance}
                      valeurLibre={lieuNaissanceLibre || undefined}
                      onSaisieLibre={setLieuNaissanceLibre}
                      placeholder="-- Choisir ou saisir --"
                      placeholderRecherche="Rechercher ou saisir une ville…"
                      aucunResultat="Aucune localité"
                      optionVide="Non renseigné"
                    />
                  </div>
                  <div className={`${s.champ} `}>
                    <label htmlFor="pays">Pays</label>
                    <input id="pays" value={pays} disabled title="Pays par défaut" />
                  </div>
                  <div className={`${s.champ} ${s.large2}`}>
                    <span className={s.etiquette}>
                      Situation matrimoniale <span className={s.facultatif}>(facultatif)</span>
                    </span>
                    <div className={s.choix} role="radiogroup" aria-label="Situation matrimoniale">
                      {SITUATIONS.map((x) => (
                        <button
                          key={x.id}
                          type="button"
                          role="radio"
                          aria-checked={situation === x.id}
                          className={`${s.option} ${situation === x.id ? s.optionActive : ''}`}
                          onClick={() => setSituation((cur) => (cur === x.id ? '' : x.id))}
                        >
                          {x.libelle}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="profession">
                      Profession <span className={s.facultatif}>(facultatif)</span>
                    </label>
                    <input id="profession" maxLength={191} placeholder="Ex. Commerçante" value={profession} onChange={(e) => setProfession(e.target.value)} />
                  </div>
                </div>
              )}

              {etape === 2 && (
                <div className={s.grille}>
                  <div className={`${s.champ} ${ko('telephone') ? s.invalide : ''}`}>
                    <div className={s.labelAvecCase}>
                      <label htmlFor="tel">
                        Téléphone <span className={s.requis}>*</span>
                      </label>
                      <label className={s.caseInline} title="Cocher si l'enfant utilise le numéro d'un parent déjà enregistré">
                        <input type="checkbox" checked={telephonePartage} onChange={(e) => setTelephonePartage(e.target.checked)} />
                        <span>N° parent / existant</span>
                      </label>
                    </div>
                    <input id="tel" inputMode="numeric" placeholder="0700000000" value={telephone} onChange={(e) => setTelephone(tel(e.target.value))} autoFocus />
                  </div>
                  <div className={`${s.champ} ${ko('contact2') ? s.invalide : ''}`}>
                    <label htmlFor="tel2">
                      2e contact <span className={s.facultatif}>(facultatif)</span>
                    </label>
                    <input id="tel2" inputMode="numeric" placeholder="0500000000" value={contact2} onChange={(e) => setContact2(tel(e.target.value))} />
                  </div>
                  <div className={`${s.champ} ${ko('email') ? s.invalide : ''}`}>
                    <label htmlFor="email">
                      Email <span className={s.facultatif}>(facultatif)</span>
                    </label>
                    <input id="email" type="email" maxLength={191} placeholder="patient@exemple.ci" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="residence">
                      Résidence actuelle <span className={s.facultatif}>(facultatif)</span>
                    </label>
                    <SelectRecherche
                      id="residence"
                      options={localites}
                      value={residence}
                      onChange={setResidence}
                      valeurLibre={residenceLibre || undefined}
                      onSaisieLibre={setResidenceLibre}
                      placeholder="-- Choisir ou saisir --"
                      placeholderRecherche="Rechercher ou saisir une ville…"
                      aucunResultat="Aucune localité"
                      optionVide="Non renseignée"
                    />
                  </div>
                  <div className={`${s.champ} ${s.large2}`}>
                    <label htmlFor="adresse">
                      Adresse <span className={s.facultatif}>(facultatif)</span>
                    </label>
                    <input id="adresse" maxLength={191} placeholder="Quartier, rue…" value={adresse} onChange={(e) => setAdresse(e.target.value)} />
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="piece">
                      Pièce d'identité <span className={s.requis}>*</span>
                    </label>
                    <select id="piece" className={s.select} value={typePiece} onChange={(e) => setTypePiece(e.target.value)}>
                      {PIECES.map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                  <div className={s.champ}>
                    {/* CNI : le numéro à saisir est le NNI (numéro national d'identification) */}
                    <label htmlFor="numpiece">
                      {typePiece === 'CNI' ? 'N° NNI' : 'N° de la pièce'} <span className={s.facultatif}>(facultatif)</span>
                    </label>
                    <input
                      id="numpiece"
                      maxLength={191}
                      placeholder={typePiece === 'CNI' ? 'Ex. CI0012345678' : ''}
                      value={numeroIdentite}
                      onChange={(e) => setNumeroIdentite(e.target.value)}
                      disabled={typePiece === 'Aucune'}
                    />
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="cmu">
                      N° CMU <span className={s.facultatif}>(facultatif)</span>
                    </label>
                    <input id="cmu" maxLength={191} value={numCmu} onChange={(e) => setNumCmu(e.target.value)} />
                  </div>
                  <p className={`${s.sousTitre} ${s.large}`}>
                    Personne à prévenir <span className={s.facultatif}>(facultatif)</span>
                  </p>
                  <div className={s.champ}>
                    <label htmlFor="unom">Nom</label>
                    <input id="unom" maxLength={191} value={urgenceNom} onChange={(e) => setUrgenceNom(e.target.value)} />
                  </div>
                  <div className={`${s.champ} ${ko('urgenceTelephone') ? s.invalide : ''}`}>
                    <label htmlFor="utel">Téléphone</label>
                    <input id="utel" inputMode="numeric" value={urgenceTelephone} onChange={(e) => setUrgenceTelephone(tel(e.target.value))} />
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="ulien">Lien</label>
                    <input id="ulien" maxLength={191} placeholder="Ex. Époux, mère…" value={urgenceLien} onChange={(e) => setUrgenceLien(e.target.value)} />
                  </div>
                </div>
              )}

              {etape === 3 && (
                <div className={s.etape3}>
                  <div className={s.recapInscription}>
                    <span className={s.avatarRecap}>{vihSida ? 'DM' : `${nom.trim()[0] ?? ''}${prenom.trim()[0] ?? ''}`.toUpperCase() || '?'}</span>
                    <div>
                      <strong>
                        {vihSida ? `Dossier anonyme · ID PVVIH : ${idPvvih.trim().toUpperCase() || '—'}` : `${nom.toUpperCase()} ${prenom}`}
                      </strong>
                      <small>
                        {genre === 'feminin' ? 'Féminin' : genre === 'masculin' ? 'Masculin' : '—'} · {telephone || 'sans téléphone'}
                      </small>
                    </div>
                    <span className={s.recapNote}>
                      {vihSida
                        ? "Le numéro de dossier (DM) sera généré à l'enregistrement et utilisé comme identifiant dans tout le processus."
                        : "Le numéro de dossier (DM) sera créé à l'enregistrement, puis la consultation s'ouvrira dans votre service."}
                    </span>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        )}

        <footer className={s.pied}>
          {etape === 1 ? (
            <Link to={base} className={c.secondaire}>
              Annuler
            </Link>
          ) : (
            <button type="button" className={c.secondaire} onClick={() => allerA(etape - 1)}>
              <FaArrowLeft aria-hidden="true" /> Précédent
            </button>
          )}
          <span className={s.piedEtape}>Étape {etape} / 3</span>
          <motion.button type="submit" className={c.principal} whileTap={{ scale: 0.97 }} disabled={envoi || !options}>
            {etape < 3 ? (
              <>
                Suivant <FaArrowRight aria-hidden="true" />
              </>
            ) : (
              <>
                <FaCheck aria-hidden="true" /> {envoi ? 'Enregistrement…' : 'Inscrire et consulter'}
              </>
            )}
          </motion.button>
        </footer>
      </form>
    </div>
  );
}
