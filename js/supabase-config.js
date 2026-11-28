/* ============================= SUPABASE CONFIGURATION ============================= */

// ⚠️ بيانات Supabase من Project Settings
const SUPABASE_URL = "https://rqcltlleqpppeywxbkpo.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Wtm3EsnJl5CGa8or1egt1g_ZLj_qw6N";

// تهيئة Supabase
let supa = null;

function initSupabase() {
  try {
    if (typeof supabase === 'undefined') {
      console.warn('Supabase library not loaded');
      return false;
    }

    // الجلسة تُحفظ في المتصفح وتُجدَّد تلقائياً: اللاعب يسجّل دخوله مرة
    // على الجهاز، ولا يُطلب منه ذلك ثانية إلا إذا ضغط «خروج».
    // مكتوبة صراحةً لا اتكالاً على الافتراضي — هذا سلوك نعتمد عليه.
    supa = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storage: window.localStorage,
        // ⚠️ لا تضبط storageKey: الجلسات المحفوظة الآن تحت المفتاح الافتراضي،
        // وتغييره يُخرج كل اللاعبين مرة واحدة — وهو عين ما نصلحه هنا.
        detectSessionInUrl: true
      }
    });
    console.log('✅ Supabase initialized');
    return true;
  } catch (error) {
    console.error('❌ Supabase initialization failed:', error);
    return false;
  }
}

// محاولة الاتصال بـ Supabase
async function testSupabaseConnection() {
  if (!supa) return false;

  try {
    // ⚠️ كان الفحص على جدول `categories` — وهو **غير موجود إطلاقاً**.
    // الإعدادات كلها في `game_settings` كصفوف (categories / points /
    // question_bank). فكان الفحص يفشل دائماً، فيطبع تحذيراً أحمر في كل تحميل
    // ويضع الحالة «📴 وضع محلي» رغم أن الاتصال سليم — وأيّهما ينتهي أخيراً
    // (هو أم سحب البيانات) هو من يحسم ما يراه اللاعب.
    const { data, error } = await supa.from('game_settings').select('id').limit(1);

    if (error) {
      console.warn('⚠️ Supabase connection warning:', error.message);
      return false;
    }

    console.log('✅ Supabase connection successful');
    return true;
  } catch (error) {
    console.error('❌ Supabase connection test failed:', error);
    return false;
  }
}

// محاولة الاتصال عند تحميل الصفحة
document.addEventListener('DOMContentLoaded', () => {
  if (!navigator.onLine) { setSyncStatus('no-network'); }
  if (initSupabase()) {
    testSupabaseConnection().then(connected => {
      setSyncStatus(connected ? 'synced' : (navigator.onLine ? 'error' : 'no-network'));
    });
  } else {
    // المكتبة لم تُحمَّل (بلا إنترنت غالباً): اللعب المحلي شغّال، ونقولها صراحة
    setSyncStatus(navigator.onLine ? 'offline' : 'no-network');
  }
});

// انقطاع الشبكة وعودتها أثناء اللعب يظهران فوراً بدل أن تبقى «متزامن» كاذبة
window.addEventListener('offline', () => setSyncStatus('no-network'));
window.addEventListener('online', () => {
  if (!supa) { setSyncStatus('offline'); return; }
  setSyncStatus('syncing');
  testSupabaseConnection().then(ok => setSyncStatus(ok ? 'synced' : 'error'));
});

/* ============================= CLOUD SYNC FUNCTIONS ============================= */

/*
  حالة الاتصال كما يراها اللاعب. كل حالة نصّ صريح (لا لون وحده)، ومعه
  `title` يشرح ماذا يعني للّعب. `lastSyncStatus` يُقرأ في لوحة الإدارة.
*/
let lastSyncStatus = 'connecting';

const SYNC_STATES = {
  connecting:   { text: '⏳ جاري الاتصال…',   color: 'var(--muted)',
                  tip: 'نحاول الوصول للسحابة — اللعب المحلي متاح الآن' },
  synced:       { text: '☁️ متصل',            color: 'var(--teamA)',
                  tip: 'متصل بالسحابة — الأونلاين والحساب متاحان' },
  syncing:      { text: '🔄 جاري المزامنة…',  color: 'var(--muted)',
                  tip: 'يُحدَّث البنك والإعدادات من السحابة' },
  error:        { text: '⚠️ تعذّر الاتصال',    color: 'var(--gold-soft)',
                  tip: 'السحابة لا تردّ — اللعب المحلي شغّال، والأونلاين قد يتعثّر' },
  'no-network': { text: '📴 بلا إنترنت',       color: 'var(--gold-soft)',
                  tip: 'لا اتصال بالإنترنت — اللعب على جهاز واحد شغّال بالكامل' },
  offline:      { text: '📴 وضع محلي',         color: 'var(--muted)',
                  tip: 'بلا سحابة — اللعب على جهاز واحد شغّال' }
};

function setSyncStatus(status) {
  const st = SYNC_STATES[status] || SYNC_STATES.offline;
  lastSyncStatus = SYNC_STATES[status] ? status : 'offline';

  // الترويسة ولوحة الإدارة معاً — كانتا تتشاركان id واحداً فلا تتحدّث الثانية
  ['syncStatus', 'adminSyncStatus'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = st.text;
    el.style.color = st.color;
    el.title = st.tip;
    el.dataset.state = lastSyncStatus;
  });
}

// دالة عامة للحصول على البيانات من Supabase
async function getFromSupabase(table, query = null) {
  if (!supa) return null;

  try {
    let qb = supa.from(table).select('*');

    if (query) {
      Object.keys(query).forEach(key => {
        qb = qb.eq(key, query[key]);
      });
    }

    const { data, error } = await qb;

    if (error) {
      console.error(`Error fetching ${table}:`, error);
      return null;
    }

    return data;
  } catch (error) {
    console.error(`Exception fetching ${table}:`, error);
    return null;
  }
}

// دالة عامة لحفظ البيانات على Supabase
async function saveToSupabase(table, record) {
  if (!supa) {
    console.warn('Supabase not initialized');
    return false;
  }

  try {
    setSyncStatus('syncing');

    const { data, error } = await supa
      .from(table)
      .upsert([record], { onConflict: 'id' });

    if (error) {
      console.error(`Error saving to ${table}:`, error);
      setSyncStatus('error');
      return false;
    }

    setSyncStatus('synced');
    return true;
  } catch (error) {
    console.error(`Exception saving to ${table}:`, error);
    setSyncStatus('error');
    return false;
  }
}

// دالة لحذف بيانات من Supabase
async function deleteFromSupabase(table, id) {
  if (!supa) return false;

  try {
    setSyncStatus('syncing');

    const { error } = await supa.from(table).delete().eq('id', id);

    if (error) {
      console.error(`Error deleting from ${table}:`, error);
      setSyncStatus('error');
      return false;
    }

    setSyncStatus('synced');
    return true;
  } catch (error) {
    console.error(`Exception deleting from ${table}:`, error);
    setSyncStatus('error');
    return false;
  }
}

// الاستماع لتغييرات البيانات (Realtime)
function subscribeToTable(table, callback) {
  if (!supa) return null;

  return supa
    .channel(`${table}_changes`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: table },
      payload => callback(payload)
    )
    .subscribe();
}

// إيقاف الاستماع
function unsubscribeFromTable(subscription) {
  if (subscription) {
    supa?.removeChannel(subscription);
  }
}
