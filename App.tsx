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
};
const TX = L[LANG] || L.en;

const TABS = [
  {key: 'home', label: TX[0], path: '/', icon: '⚖️'},
  {key: 'dok', label: TX[1], path: '/dokumenti', icon: '📄'},
  {key: 'uz', label: TX[2], path: '/uznemums', icon: '🏢'},
  {key: 'ask', label: TX[3], path: '/jautajums', icon: '💬'},
  {key: 'konts', label: TX[4], path: '/konts', icon: '👤'},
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
  })(); true;`;

export default function App() {
  const web = useRef<any>(null);
  const [tab, setTab] = useState('home');
  const [online, setOnline] = useState(true);
  const [locked, setLocked] = useState(false);
  const [lockOn, setLockOn] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => NetInfo.addEventListener(s => setOnline(!!s.isConnected)), []);

  // Face ID / Touch ID — ja lietotājs ieslēdzis aizsardzību
  const unlock = useCallback(async () => {
    const r = await LocalAuthentication.authenticateAsync({promptMessage: TX[5], cancelLabel: TX[6]});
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
      <Pressable style={s.btn} onPress={unlock}><Text style={s.btnT}>{TX[5]}</Text></Pressable>
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={[s.fill, {backgroundColor: INK}]}>
      <StatusBar style="light" />
      {!online && <View style={s.off}><Text style={s.offT}>{TX[7]}</Text></View>}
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
            <View style={[s.fill, s.center]}><Text style={s.offT}>{TX[8]}</Text>
              <Pressable style={s.btn} onPress={() => web.current?.reload()}><Text style={s.btnT}>{TX[9]}</Text></Pressable></View>
          )}
        />
        {loading && <View style={[StyleSheet.absoluteFill, s.center, {backgroundColor: INK}]}><ActivityIndicator color={GOLD} size="large" /></View>}
      </View>
      <View style={s.bar}>
        {TABS.map(t => (
          <Pressable key={t.key} style={s.tab} onPress={() => go(t)} accessibilityRole="tab" accessibilityState={{selected: tab === t.key}}>
            <Text style={s.ico}>{t.icon}</Text>
            <Text style={[s.lbl, tab === t.key && {color: GOLD}]}>{t.label}</Text>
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
