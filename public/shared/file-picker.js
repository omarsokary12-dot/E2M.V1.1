/* E2M branded native file picker. Keeps the original input/form semantics and upload handlers. */
(function () {
  'use strict';
  var E2MFilePicker = window.E2MFilePicker = window.E2MFilePicker || {};
  var ready = new WeakSet();
  function labelFor(input) {
    var explicit = input.getAttribute('aria-label');
    if (explicit) return explicit;
    var labels = input.labels ? Array.prototype.map.call(input.labels, function (label) { return label.textContent.trim(); }).filter(Boolean) : [];
    return labels[0] || 'File upload';
  }
  function init(root) {
    var scope = root || document;
    var inputs = scope.querySelectorAll ? scope.querySelectorAll('input[type="file"]') : [];
    Array.prototype.forEach.call(inputs, function (input) {
      if (ready.has(input) || input.dataset.e2mFilePicker === 'true') return;
      ready.add(input);
      input.dataset.e2mFilePicker = 'true';
      if (!input.hasAttribute('aria-label')) input.setAttribute('aria-label', labelFor(input));
      var wrapper = document.createElement('span');
      wrapper.className = 'e2m-file-picker';
      wrapper.setAttribute('data-file-picker', '');
      wrapper.setAttribute('aria-label', labelFor(input));
      input.parentNode.insertBefore(wrapper, input);
      wrapper.appendChild(input);
      var button = document.createElement('span');
      button.className = 'e2m-file-picker__button';
      button.setAttribute('aria-hidden', 'true');
      var name = document.createElement('span');
      name.className = 'e2m-file-picker__name';
      name.setAttribute('aria-live', 'polite');
      wrapper.append(button, name);
      var update = function () {
        var isArabic = document.documentElement.lang === 'ar';
        var files = Array.prototype.slice.call(input.files || []);
        button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5v3A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5v-3"/></svg><span>' + (isArabic ? 'اختيار ملف' : 'Choose file') + '</span>';
        name.textContent = files.length
          ? (files.length === 1 ? files[0].name : (isArabic ? files.length + ' ملفات محددة' : files.length + ' files selected'))
          : (isArabic ? 'لم يتم اختيار ملف' : 'No file chosen');
        wrapper.classList.toggle('has-file', files.length > 0);
        wrapper.classList.toggle('is-disabled', !!input.disabled);
      };
      wrapper.__e2mRefreshFilePicker = update;
      input.addEventListener('change', update);
      input.addEventListener('focus', function () { wrapper.classList.add('is-focused'); });
      input.addEventListener('blur', function () { wrapper.classList.remove('is-focused'); });
      if (input.form) input.form.addEventListener('reset', function () { window.setTimeout(update, 0); });
      update();
    });
  }
  E2MFilePicker.init = init;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(document); }, { once: true });
  else init(document);
  if ('MutationObserver' in window) {
    var observer = new MutationObserver(function (records) {
      records.forEach(function (record) {
        if (record.type === 'attributes' && record.attributeName === 'lang') {
          document.querySelectorAll('.e2m-file-picker').forEach(function (picker) {
            if (typeof picker.__e2mRefreshFilePicker === 'function') picker.__e2mRefreshFilePicker();
          });
          return;
        }
        Array.prototype.forEach.call(record.addedNodes, function (node) {
          if (node.nodeType === 1) {
            if (node.matches && node.matches('input[type="file"]')) init(node.parentNode || document);
            else init(node);
          }
        });
      });
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }
})();
