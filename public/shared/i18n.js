/* E2M bilingual UI preference and lightweight text dictionary. Direction is switched
   at the document root; dynamic text nodes are translated by exact phrase only. */
(function () {
  'use strict';
  const E2M = window.E2M = window.E2M || {};
  const KEY = 'e2m-language';
  const AR = {
    'Dashboard':'لوحة التحكم','Tasks':'المهام','Team':'الفريق','Messages':'الرسائل','Reports':'التقارير','Analytics':'التحليلات','Organization':'المؤسسة','Notifications':'الإشعارات','Settings':'الإعدادات','Profile':'الملف الشخصي',
    'Work':'العمل','Account':'الحساب','Search':'بحث','Search workspace':'البحث في مساحة العمل','Owner':'مالك الشركة','Manager':'مدير','Employee':'موظف','Sign in':'تسجيل الدخول','Sign out':'تسجيل الخروج','Create account':'إنشاء حساب','Create an account':'إنشاء حساب','Forgot your password?':'هل نسيت كلمة المرور؟','Work email':'البريد الإلكتروني للعمل','Password':'كلمة المرور','Full name':'الاسم الكامل','Confirm password':'تأكيد كلمة المرور','Company owner':'مالك الشركة','Invitation code':'رمز الدعوة','Company name':'اسم الشركة','Terms':'الشروط','Privacy Policy':'سياسة الخصوصية',
    'Summary':'الملخص','Task status':'حالة المهام','Completions per day':'المهام المكتملة يوميًا','Upcoming deadlines':'المواعيد القادمة','Awaiting review':'بانتظار المراجعة','My open tasks':'مهامي المفتوحة','Team workload':'عبء عمل الفريق','Priorities':'الأولويات','Recent notifications':'آخر الإشعارات','Range':'الفترة','Last 7 days':'آخر 7 أيام','Last 30 days':'آخر 30 يومًا','Last 90 days':'آخر 90 يومًا','All time':'كل الفترات','Customise':'تخصيص','Company overview':'نظرة عامة على الشركة','Your dashboard':'لوحة التحكم الخاصة بك','Company view · everyone in the workspace':'عرض الشركة · جميع أعضاء مساحة العمل','Your work · tasks assigned to you':'عملك · المهام المسندة إليك',
    'Assigned':'مسندة','In progress':'قيد التنفيذ','Blocked':'متوقفة','In review':'قيد المراجعة','Changes requested':'مطلوب تعديل','Approved':'معتمدة','Completed':'مكتملة','Low':'منخفضة','Normal':'عادية','High':'عالية','Urgent':'عاجلة','Tasks':'المهام','Completed':'مكتملة','Overdue':'متأخرة','Awaiting review':'بانتظار المراجعة','Calendar':'التقويم','Save':'حفظ','Cancel':'إلغاء','Delete':'حذف','Edit':'تعديل','Update':'تحديث','Refresh':'تحديث','Loading':'جارٍ التحميل','Retry':'إعادة المحاولة','No tasks yet.':'لا توجد مهام بعد.','No results':'لا توجد نتائج','Create task':'إنشاء مهمة','New task':'مهمة جديدة','Add task':'إضافة مهمة','All tasks':'كل المهام','My tasks':'مهامي','Filters':'عوامل التصفية','Filter':'تصفية','Sort':'ترتيب','Status':'الحالة','Priority':'الأولوية','Due date':'تاريخ الاستحقاق','Assignee':'المسؤول','Assignees':'المسؤولون','Department':'القسم','Search tasks':'البحث في المهام','Search people':'البحث عن أعضاء','Send':'إرسال','Reply':'رد','View all':'عرض الكل','View details':'عرض التفاصيل','See all':'عرض الكل','Mark as read':'تحديد كمقروء','Mark all as read':'تحديد الكل كمقروء','No notifications yet':'لا توجد إشعارات بعد','No messages yet':'لا توجد رسائل بعد','No tasks in this period.':'لا توجد مهام خلال هذه الفترة.','No completions to show yet.':'لا توجد مهام مكتملة لعرضها بعد.','No tasks yet.':'لا توجد مهام بعد.','Save changes':'حفظ التغييرات','Discard changes':'تجاهل التغييرات','Back':'رجوع','Continue':'متابعة','Continue to workspace':'المتابعة إلى مساحة العمل','Create workspace':'إنشاء مساحة عمل','Join workspace':'الانضمام إلى مساحة عمل','Choose file':'اختيار ملف','Upload photo':'رفع صورة','Change photo':'تغيير الصورة','Remove photo':'إزالة الصورة','Today':'اليوم','Yesterday':'أمس','This week':'هذا الأسبوع','This month':'هذا الشهر','Active':'نشط','Inactive':'غير نشط','Completed':'مكتملة','In progress':'قيد التنفيذ','Blocked':'متوقفة','Assigned':'مسندة','Submitted for review':'مرسلة للمراجعة','Changes requested':'مطلوب تعديل','Approved':'معتمدة','Overdue':'متأخرة','On track':'على المسار الصحيح','Workspace':'مساحة العمل','Members':'الأعضاء','Member':'عضو','Overview':'نظرة عامة','Activity':'النشاط','Recent activity':'النشاط الأخير','Performance':'الأداء','Progress':'التقدم','Team members':'أعضاء الفريق','Upcoming':'القادمة','Due soon':'قريبة الاستحقاق','Loading…':'جارٍ التحميل…','Refresh data':'تحديث البيانات','Retry':'إعادة المحاولة','Close':'إغلاق','Open':'فتح','More':'المزيد','Less':'أقل','Apply':'تطبيق','Clear':'مسح','Export':'تصدير','Download':'تنزيل','Upload':'رفع','Create':'إنشاء','Update':'تحديث','Delete':'حذف','Edit':'تعديل','Cancel':'إلغاء','Confirm':'تأكيد','Name':'الاسم','Email':'البريد الإلكتروني','Role':'الدور','Title':'المسمى الوظيفي','Photo':'الصورة','Description':'الوصف','Notes':'ملاحظات','Message':'رسالة','Due':'موعد التسليم','Created':'تاريخ الإنشاء','Updated':'آخر تحديث','Actions':'الإجراءات','No data yet':'لا توجد بيانات بعد' ,'Create your account':'أنشئ حسابك','Confirm your email':'أكد بريدك الإلكتروني','Already registered?':'لديك حساب بالفعل؟','Welcome back.':'مرحبًا بعودتك.','Set up your workspace.':'أنشئ مساحة العمل الخاصة بك.','Use the email and password you registered with.':'استخدم البريد الإلكتروني وكلمة المرور اللذين سجلت بهما.','Pick up where you left off. Your tasks, reviews and conversations are in your workspace.':'تابع من حيث توقفت. مهامك ومراجعاتك ومحادثاتك موجودة في مساحة عملك.',
    'Switch to light theme':'التبديل إلى المظهر الفاتح','Switch to dark theme':'التبديل إلى المظهر الداكن','Use system theme':'استخدام مظهر الجهاز','Switch language to Arabic':'التبديل إلى العربية','Switch language to English':'التبديل إلى الإنجليزية','Profile':'الملف الشخصي','Your account':'حسابك','Connection lost.':'انقطع الاتصال.','Back online.':'عاد الاتصال.','You are offline. Changes will not save until the connection returns.':'أنت غير متصل. لن تُحفظ التغييرات حتى يعود الاتصال.'
  };
  const originals = new WeakMap();
  const rendered = new WeakMap();
  let current = 'en';
  let observer = null;
  function translate(value) {
    const raw = String(value == null ? '' : value);
    const trimmed = raw.trim();
    if (current !== 'ar' || !trimmed || !Object.prototype.hasOwnProperty.call(AR, trimmed)) return raw;
    const leading = raw.match(/^\s*/)[0], trailing = raw.match(/\s*$/)[0];
    return leading + AR[trimmed] + trailing;
  }
  function applyText(node) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    const value = node.nodeValue;
    let original = originals.get(node);
    if (original === undefined) { original = value; originals.set(node, original); }
    else if (rendered.has(node) && value !== rendered.get(node)) { original = value; originals.set(node, original); }
    const next = translate(original);
    if (value !== next) { rendered.set(node, next); node.nodeValue = next; }
    else rendered.set(node, value);
  }
  const TRANSLATABLE_ATTRIBUTES = ['placeholder', 'title', 'aria-label'];
  function applyAttributes(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE || /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE|SVG)$/i.test(element.tagName)) return;
    TRANSLATABLE_ATTRIBUTES.forEach((attr) => {
      if (!element.hasAttribute(attr)) return;
      const sourceKey = 'data-e2m-original-' + attr;
      const currentValue = element.getAttribute(attr) || '';
      let original = element.getAttribute(sourceKey);
      if (original === null || currentValue !== translate(original)) {
        original = currentValue;
        element.setAttribute(sourceKey, original);
      }
      const next = translate(original);
      if (currentValue !== next) element.setAttribute(attr, next);
    });
  }
  function applyTree(root) {
    if (!root) return;
    if (root.nodeType === Node.TEXT_NODE) { applyText(root); return; }
    if (root.nodeType !== Node.ELEMENT_NODE && root !== document) return;
    if (root.nodeType === Node.ELEMENT_NODE && /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE|SVG)$/i.test(root.tagName)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ALL, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE && /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE|SVG)$/i.test(node.tagName)) return NodeFilter.FILTER_REJECT;
        if (node.nodeType === Node.TEXT_NODE) {
          const p = node.parentElement;
          if (!p || p.closest('[data-no-translate]')) return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) applyText(node);
      else if (node.nodeType === Node.ELEMENT_NODE) applyAttributes(node);
    }
    if (root.nodeType === Node.ELEMENT_NODE) applyAttributes(root);
  }
  function updateButtons() {
    document.querySelectorAll('[data-language-toggle]').forEach((button) => {
      button.textContent = current === 'ar' ? 'EN' : 'AR';
      button.setAttribute('aria-label', current === 'ar' ? 'Switch language to English' : 'Switch language to Arabic');
      button.setAttribute('title', current === 'ar' ? 'English' : 'العربية');
    });
  }
  function set(language) {
    current = language === 'ar' ? 'ar' : 'en';
    try { localStorage.setItem(KEY, current); } catch (_) {}
    document.documentElement.lang = current;
    document.documentElement.dir = current === 'ar' ? 'rtl' : 'ltr';
    applyTree(document);
    updateButtons();
    document.dispatchEvent(new CustomEvent('e2m:languagechange', { detail: { language: current } }));
  }
  function init() {
    try { current = localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en'; } catch (_) { current = 'en'; }
    document.documentElement.lang = current;
    document.documentElement.dir = current === 'ar' ? 'rtl' : 'ltr';
    applyTree(document);
    updateButtons();
    if (observer) observer.disconnect();
    observer = new MutationObserver((records) => {
      records.forEach((record) => {
        if (record.type === 'characterData') applyText(record.target);
        (record.addedNodes || []).forEach((node) => applyTree(node));
      });
    });
    observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: TRANSLATABLE_ATTRIBUTES });
  }
  E2M.i18n = { current: () => current, set, toggle: () => set(current === 'ar' ? 'en' : 'ar'), t: (value) => translate(value), refresh: () => { applyTree(document); updateButtons(); } };
  document.addEventListener('click', (event) => {
    const button = event.target.closest && event.target.closest('[data-language-toggle]');
    if (button) { event.preventDefault(); E2M.i18n.toggle(); }
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
