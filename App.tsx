// verdikts.eu — iPhone / Android aplikācija V1
// Vietne iekšā + iebūvētas lietas: apakšējā izvēlne, sēžu atgādinājumi (paziņojumi),
// Face ID aizsardzība, dokumentu kopīgošana, darbs bez interneta (paziņojums), saites ārā — Safari.
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, AppState, Linking, Platform, Pressable, SafeAreaView, Share, StyleSheet, Text, View} from 'react-native';
import {WebView as RNWebView, WebViewMessageEvent, WebViewNavigation} from 'react-native-webview';
const WebView: any = RNWebView;
import {StatusBar} from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';
import NetInfo from '@react-native-community/netinfo';

const HOST = 'https://verdikts.eu';
const GOLD = '#c9a227';
const INK = '#0f1724';

// Tālruņa valoda → lietotne un vietne atveras tajā valodā (citādi angliski)
const LANGS = ['lv','en','ru','lt','et','uk','pl','de','fi','sv','nb','da','fr','es','it','pt','nl','cs','sl','sk','hr','hu','ro','bg','el','mt','ga'];
let DEV = 'en';
try { DEV = String(Intl.DateTimeFormat().resolvedOptions().locale || 'en').toLowerCase().split(/[-_]/)[0]; } catch {}
if (DEV === 'no' || DEV === 'nn') DEV = 'nb';
const LANG = LANGS.includes(DEV) ? DEV : 'en';
const L: Record<string, string[]> = {
  // Sākums, Dokumenti, Uzņēmumi, Jautāt, Konts, Atbloķēt ar Face ID, Atcelt, Nav interneta, Neizdevās ielādēt, Mēģināt vēlreiz
  lv: ['Sākums','Dokumenti','Uzņēmumi','Jautāt','Konts','Atbloķēt ar Face ID','Atcelt','Nav interneta — dati var būt novecojuši','Neizdevās ielādēt. Pārbaudi internetu.','Mēģināt vēlreiz'],
  en: ['Home','Documents','Companies','Ask','Account','Unlock with Face ID','Cancel','No internet — data may be outdated','Could not load. Check your internet.','Try again'],
  ru: ['Главная','Документы','Компании','Спросить','Аккаунт','Разблокировать Face ID','Отмена','Нет интернета — данные могут быть устаревшими','Не удалось загрузить. Проверьте интернет.','Повторить'],
  lt: ['Pradžia','Dokumentai','Įmonės','Klausti','Paskyra','Atrakinti su Face ID','Atšaukti','Nėra interneto — duomenys gali būti pasenę','Nepavyko įkelti. Patikrinkite internetą.','Bandyti dar kartą'],
  et: ['Avaleht','Dokumendid','Ettevõtted','Küsi','Konto','Ava Face ID-ga','Tühista','Internetti pole — andmed võivad olla vananenud','Laadimine ebaõnnestus. Kontrolli internetti.','Proovi uuesti'],
  uk: ['Головна','Документи','Компанії','Запитати','Акаунт','Розблокувати Face ID','Скасувати','Немає інтернету — дані можуть бути застарілими','Не вдалося завантажити. Перевірте інтернет.','Спробувати ще'],
  pl: ['Start','Dokumenty','Firmy','Zapytaj','Konto','Odblokuj Face ID','Anuluj','Brak internetu — dane mogą być nieaktualne','Nie udało się wczytać. Sprawdź internet.','Spróbuj ponownie'],
  de: ['Start','Dokumente','Firmen','Fragen','Konto','Mit Face ID entsperren','Abbrechen','Kein Internet — Daten evtl. veraltet','Laden fehlgeschlagen. Internet prüfen.','Erneut versuchen'],
  fr: ['Accueil','Documents','Sociétés','Question','Compte','Déverrouiller avec Face ID','Annuler','Pas d’internet — données peut-être obsolètes','Échec du chargement. Vérifiez internet.','Réessayer'],
  es: ['Inicio','Documentos','Empresas','Preguntar','Cuenta','Desbloquear con Face ID','Cancelar','Sin internet — datos quizá desactualizados','No se pudo cargar. Revisa internet.','Reintentar'],
  fi: ['Etusivu','Asiakirjat','Yritykset','Kysy','Tili','Avaa Face ID:llä','Peruuta','Ei internetiä — tiedot voivat olla vanhoja','Lataus epäonnistui. Tarkista internet.','Yritä uudelleen'],
  sv: ['Hem','Dokument','Företag','Fråga','Konto','Lås upp med Face ID','Avbryt','Inget internet — data kan vara inaktuella','Kunde inte laddas. Kontrollera internet.','Försök igen'],
  nb: ['Hjem','Dokumenter','Selskaper','Spør','Konto','Lås opp med Face ID','Avbryt','Ingen internett — data kan være utdaterte','Kunne ikke laste. Sjekk internett.','Prøv igjen'],
  da: ['Hjem','Dokumenter','Virksomheder','Spørg','Konto','Lås op med Face ID','Annuller','Intet internet — data kan være forældede','Kunne ikke indlæse. Tjek internettet.','Prøv igen'],
  it: ['Home','Documenti','Aziende','Chiedi','Account','Sblocca con Face ID','Annulla','Nessuna connessione — dati forse non aggiornati','Caricamento non riuscito. Controlla internet.','Riprova'],
  pt: ['Início','Documentos','Empresas','Perguntar','Conta','Desbloquear com Face ID','Cancelar','Sem internet — dados podem estar desatualizados','Não foi possível carregar. Verifique a internet.','Tentar novamente'],
  nl: ['Start','Documenten','Bedrijven','Vragen','Account','Ontgrendel met Face ID','Annuleren','Geen internet — gegevens kunnen verouderd zijn','Laden mislukt. Controleer internet.','Opnieuw proberen'],
  cs: ['Domů','Dokumenty','Firmy','Zeptat se','Účet','Odemknout Face ID','Zrušit','Bez internetu — data mohou být zastaralá','Nepodařilo se načíst. Zkontrolujte internet.','Zkusit znovu'],
  sl: ['Domov','Dokumenti','Podjetja','Vprašaj','Račun','Odkleni s Face ID','Prekliči','Ni interneta — podatki so morda zastareli','Nalaganje ni uspelo. Preverite internet.','Poskusi znova'],
  sk: ['Domov','Dokumenty','Firmy','Opýtať sa','Účet','Odomknúť Face ID','Zrušiť','Bez internetu — údaje môžu byť zastarané','Nepodarilo sa načítať. Skontrolujte internet.','Skúsiť znova'],
  hr: ['Početna','Dokumenti','Tvrtke','Pitaj','Račun','Otključaj s Face ID','Odustani','Nema interneta — podaci mogu biti zastarjeli','Učitavanje nije uspjelo. Provjerite internet.','Pokušaj ponovno'],
  hu: ['Kezdőlap','Dokumentumok','Cégek','Kérdés','Fiók','Feloldás Face ID-val','Mégse','Nincs internet — az adatok elavultak lehetnek','Nem sikerült betölteni. Ellenőrizd az internetet.','Újra'],
  ro: ['Acasă','Documente','Companii','Întreabă','Cont','Deblochează cu Face ID','Anulează','Fără internet — datele pot fi învechite','Nu s-a putut încărca. Verifică internetul.','Încearcă din nou'],
  bg: ['Начало','Документи','Фирми','Попитай','Профил','Отключи с Face ID','Отказ','Няма интернет — данните може да са остарели','Неуспешно зареждане. Проверете интернета.','Опитай пак'],
  el: ['Αρχική','Έγγραφα','Εταιρείες','Ρώτα','Λογαριασμός','Ξεκλείδωμα με Face ID','Άκυρο','Χωρίς internet — τα δεδομένα ίσως είναι παλιά','Αποτυχία φόρτωσης. Ελέγξτε το internet.','Δοκιμή ξανά'],
  mt: ['Dar','Dokumenti','Kumpaniji','Staqsi','Kont','Iftaħ b\'Face ID','Ikkanċella','M\'hemmx internet — id-data tista\' tkun antika','Ma setax jitgħabba. Iċċekkja l-internet.','Erġa\' pprova'],
  ga: ['Baile','Doiciméid','Comhlachtaí','Fiafraigh','Cuntas','Díghlasáil le Face ID','Cealaigh','Gan idirlíon — d\'fhéadfadh sonraí a bheith as dáta','Níorbh fhéidir lódáil. Seiceáil an t-idirlíon.','Bain triail eile as'],
};
const TX = L[LANG] || L.en;

const TABS = [
  {key: 'home', i: 0, label: TX[0], path: '/', icon: '⚖️'},
  {key: 'dok', i: 1, label: TX[1], path: '/dokumenti', icon: '📄'},
  {key: 'uz', i: 2, label: TX[2], path: '/uznemums', icon: '🏢'},
  {key: 'ask', i: 3, label: TX[3], path: '/jautajums', icon: '💬'},
  {key: 'konts', i: 4, label: TX[4], path: '/konts', icon: '👤'},
];

Notifications.setNotificationHandler({
  handleNotification: async () => ({shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false}),
});

// Vietne var sūtīt aplikācijai ziņas: {type:'remind'|'share'|'lock'|'haptic', ...}
const BRIDGE = `
  (function(){
    window.verdiktsApp = {
      remind: function(o){ window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:'remind'}, o))); },
      share: function(text, title){ window.ReactNativeWebView.postMessage(JSON.stringify({type:'share', text:text, title:title||''})); },
      lock: function(on){ window.ReactNativeWebView.postMessage(JSON.stringify({type:'lock', on:!!on})); }
    };
    document.documentElement.classList.add('in-app');
    var vxL = '';
    function vxLang(){ try { var l = (document.documentElement.getAttribute('lang') || '').toLowerCase().split('-')[0]; if (l && l !== vxL) { vxL = l; window.ReactNativeWebView.postMessage(JSON.stringify({type:'lang', lang:l})); } } catch(e){} }
    try { new MutationObserver(vxLang).observe(document.documentElement, {attributes:true, attributeFilter:['lang']}); } catch(e){}
    document.addEventListener('DOMContentLoaded', vxLang); window.addEventListener('load', vxLang); setTimeout(vxLang, 1500);
  })(); true;`;

export default function App() {
  const web = useRef<any>(null);
  const [tab, setTab] = useState('home');
  const [online, setOnline] = useState(true);
  const [locked, setLocked] = useState(false);
  const [lockOn, setLockOn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState(LANG);
  const T = L[lang] || L.en;
  const tRef = useRef(T); tRef.current = T;

  useEffect(() => NetInfo.addEventListener(s => setOnline(!!s.isConnected)), []);

  // Face ID / Touch ID — ja lietotājs ieslēdzis aizsardzību
  const unlock = useCallback(async () => {
    const r = await LocalAuthentication.authenticateAsync({promptMessage: tRef.current[5], cancelLabel: tRef.current[6]});
    if (r.success) setLocked(false);
  }, []);
  useEffect(() => {
    SecureStore.getItemAsync('lock').then(v => { if (v === '1') { setLockOn(true); setLocked(true); unlock(); } });
    const sub = AppState.addEventListener('change', s => { if (s === 'background' && lockOn) setLocked(true); });
    return () => sub.remove();
  }, [lockOn, unlock]);

  const go = (t: typeof TABS[number]) => {
    Haptics.selectionAsync();
    setTab(t.key);
    web.current?.injectJavaScript(`window.location.href='${HOST}${t.path}'; true;`);
  };

  const onMessage = async (e: WebViewMessageEvent) => {
    let m: any; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.type === 'lang' && typeof m.lang === 'string') { const l = m.lang === 'no' || m.lang === 'nn' ? 'nb' : m.lang; if (L[l]) setLang(l); }
    if (m.type === 'share') await Share.share({message: String(m.text || ''), title: String(m.title || 'verdikts.eu')});
    if (m.type === 'lock') {
      if (m.on) { const ok = await LocalAuthentication.hasHardwareAsync(); if (!ok) return; }
      await SecureStore.setItemAsync('lock', m.on ? '1' : '0'); setLockOn(!!m.on);
    }
    if (m.type === 'remind' && m.date) {
      // Atgādinājums dienu pirms tiesas sēdes plkst. 9:00 un 2 stundas pirms
      const {status} = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') return;
      const when = new Date(m.date);
      const dayBefore = new Date(when); dayBefore.setDate(when.getDate() - 1); dayBefore.setHours(9, 0, 0, 0);
      const twoH = new Date(when.getTime() - 2 * 3600 * 1000);
      for (const d of [dayBefore, twoH]) {
        if (d.getTime() > Date.now()) await Notifications.scheduleNotificationAsync({
          content: {title: m.title || 'Tiesas sēde', body: m.body || 'Atgādinājums par tiesas sēdi', data: {url: m.url || HOST + '/konts'}},
          trigger: {type: Notifications.SchedulableTriggerInputTypes.DATE, date: d},
        });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  };

  // Paziņojuma atvēršana — uz attiecīgo lapu
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      const url = String(r.notification.request.content.data?.url || '');
      if (url.startsWith(HOST)) web.current?.injectJavaScript(`window.location.href='${url}'; true;`);
    });
    return () => sub.remove();
  }, []);

  // Ārējās saites (eparaksts.lv, ur.gov.lv u.c.) — atver Safari
  const onShould = (r: WebViewNavigation) => {
    if (r.url.startsWith(HOST) || r.url.startsWith('about:') || r.url.startsWith('blob:') || r.url.startsWith('data:')) return true;
    if (/accounts\.google\.com|gstatic\.com/.test(r.url)) return true;
    Linking.openURL(r.url); return false;
  };

  const onNav = (n: WebViewNavigation) => {
    const p = n.url.replace(HOST, '').split(/[?#]/)[0].replace(/\.html$/, '') || '/';
    const t = TABS.find(x => x.path !== '/' && p.startsWith(x.path)) || (p === '/' ? TABS[0] : null);
    if (t) setTab(t.key);
  };

  if (locked) return (
    <SafeAreaView style={[s.fill, s.center, {backgroundColor: INK}]}>
      <Text style={s.lockT}>🔒 verdikts.eu</Text>
      <Pressable style={s.btn} onPress={unlock}><Text style={s.btnT}>{T[5]}</Text></Pressable>
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={[s.fill, {backgroundColor: INK}]}>
      <StatusBar style="light" />
      {!online && <View style={s.off}><Text style={s.offT}>{T[7]}</Text></View>}
      <View style={s.fill}>
        <WebView
          ref={web}
          source={{uri: HOST + '/?app=ios&lang=' + LANG}}
          injectedJavaScriptBeforeContentLoaded={BRIDGE}
          onMessage={onMessage}
          onShouldStartLoadWithRequest={onShould}
          onNavigationStateChange={onNav}
          onLoadEnd={() => setLoading(false)}
          allowsBackForwardNavigationGestures
          pullToRefreshEnabled
          sharedCookiesEnabled
          domStorageEnabled
          applicationNameForUserAgent="verdikts-app/1.0"
          renderError={() => (
            <View style={[s.fill, s.center]}><Text style={s.offT}>{T[8]}</Text>
              <Pressable style={s.btn} onPress={() => web.current?.reload()}><Text style={s.btnT}>{T[9]}</Text></Pressable></View>
          )}
        />
        {loading && <View style={[StyleSheet.absoluteFill, s.center, {backgroundColor: INK}]}><ActivityIndicator color={GOLD} size="large" /></View>}
      </View>
      <View style={s.bar}>
        {TABS.map(t => (
          <Pressable key={t.key} style={s.tab} onPress={() => go(t)} accessibilityRole="tab" accessibilityState={{selected: tab === t.key}}>
            <Text style={s.ico}>{t.icon}</Text>
            <Text style={[s.lbl, tab === t.key && {color: GOLD}]}>{T[t.i]}</Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  fill: {flex: 1},
  center: {alignItems: 'center', justifyContent: 'center', padding: 24},
  bar: {flexDirection: 'row', backgroundColor: INK, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#2a3446', paddingBottom: Platform.OS === 'android' ? 6 : 0},
  tab: {flex: 1, alignItems: 'center', paddingVertical: 6, minHeight: 50},
  ico: {fontSize: 20},
  lbl: {fontSize: 11, color: '#c8d0dc', marginTop: 2},
  off: {backgroundColor: '#b3261e', padding: 6},
  offT: {color: '#fff', textAlign: 'center', fontSize: 14},
  lockT: {color: '#fff', fontSize: 28, marginBottom: 24},
  btn: {backgroundColor: GOLD, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 10, marginTop: 16},
  btnT: {color: '#1a1204', fontWeight: '700', fontSize: 16},
});
