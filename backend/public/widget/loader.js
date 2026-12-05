(function () {
  if (window.__sheuli_widget_loaded) return;
  window.__sheuli_widget_loaded = true;

  var script = document.currentScript;
  var widgetId = script && script.getAttribute('data-widget-id');
  if (!widgetId) return;

  var base = script.src.replace(/\/widget\/loader\.js.*$/, '');
  var visitorId = localStorage.getItem('sheuli_vid');
  if (!visitorId) {
    visitorId = 'v_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('sheuli_vid', visitorId);
  }

  var cfg = null;
  var open = false;
  var messages = [];

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'style' && typeof attrs[k] === 'object') {
        Object.assign(el.style, attrs[k]);
      } else if (k.slice(0, 2) === 'on') {
        el.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
      } else {
        el.setAttribute(k, attrs[k]);
      }
    });
    (children || []).forEach(function (c) {
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  var root = h('div', { id: 'sheuli-widget', style: { position: 'fixed', bottom: '20px', right: '20px', zIndex: '999999', fontFamily: '-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif' } });
  document.body.appendChild(root);

  var bubble = h('button', {
    style: { width: '56px', height: '56px', borderRadius: '50%', border: 'none', cursor: 'pointer', boxShadow: '0 4px 12px rgba(0,0,0,.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'transform .2s' },
    onClick: function () { toggle(); }
  });
  bubble.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" fill="white"/></svg>';
  root.appendChild(bubble);

  var panel = h('div', {
    style: { display: 'none', position: 'absolute', bottom: '70px', right: '0', width: '360px', maxWidth: 'calc(100vw - 32px)', height: '480px', maxHeight: 'calc(100vh - 100px)', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 8px 30px rgba(0,0,0,.2)', background: '#fff', flexDirection: 'column' }
  });
  root.appendChild(panel);

  var header = h('div', { style: { padding: '16px', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' } });
  var headerDot = h('span', { style: { width: '8px', height: '8px', borderRadius: '50%', background: '#4ade80', flexShrink: '0' } });
  var headerText = h('span', { style: { fontWeight: '600', fontSize: '15px' } });
  header.appendChild(headerDot);
  header.appendChild(headerText);
  panel.appendChild(header);

  var body = h('div', { style: { flex: '1', overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '8px', background: '#f9fafb' } });
  panel.appendChild(body);

  var footer = h('form', {
    style: { display: 'flex', gap: '8px', padding: '12px', borderTop: '1px solid #e5e7eb', background: '#fff' },
    onSubmit: function (e) { e.preventDefault(); send(); }
  });
  var input = h('input', {
    type: 'text',
    placeholder: 'মেসেজ লিখুন...',
    style: { flex: '1', border: '1px solid #d1d5db', borderRadius: '8px', padding: '8px 12px', fontSize: '14px', outline: 'none' }
  });
  var sendBtn = h('button', {
    type: 'submit',
    style: { border: 'none', borderRadius: '8px', padding: '8px 16px', color: '#fff', fontWeight: '600', fontSize: '14px', cursor: 'pointer' }
  }, ['পাঠান']);
  footer.appendChild(input);
  footer.appendChild(sendBtn);
  panel.appendChild(footer);

  function applyColor(color) {
    bubble.style.background = color;
    header.style.background = color;
    sendBtn.style.background = color;
  }

  function addMsg(text, dir) {
    var isOut = dir === 'out';
    var msg = h('div', {
      style: {
        maxWidth: '80%', padding: '8px 12px', borderRadius: '12px', fontSize: '14px', lineHeight: '1.4', wordBreak: 'break-word',
        alignSelf: isOut ? 'flex-start' : 'flex-end',
        background: isOut ? (cfg ? cfg.color : '#6366f1') : '#e5e7eb',
        color: isOut ? '#fff' : '#111'
      }
    }, [text]);
    body.appendChild(msg);
    body.scrollTop = body.scrollHeight;
  }

  function send() {
    var text = input.value.trim();
    if (!text) return;
    addMsg(text, 'in');
    input.value = '';
    input.disabled = true;
    sendBtn.disabled = true;
    fetch(base + '/widget/message/' + widgetId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, visitorId: visitorId })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data.reply) addMsg(data.reply, 'out');
      })
      .catch(function () {
        addMsg('দুঃখিত, সংযোগে সমস্যা হচ্ছে।', 'out');
      })
      .finally(function () {
        input.disabled = false;
        sendBtn.disabled = false;
        input.focus();
      });
  }

  function toggle() {
    open = !open;
    panel.style.display = open ? 'flex' : 'none';
    if (open) input.focus();
  }

  function loadHistory() {
    fetch(base + '/widget/history/' + widgetId + '/' + visitorId)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        (data.messages || []).forEach(function (m) {
          addMsg(m.body, m.direction === 'in' ? 'in' : 'out');
        });
      })
      .catch(function () {});
  }

  fetch(base + '/widget/config/' + widgetId)
    .then(function (r) { return r.json(); })
    .then(function (data) {
      cfg = data;
      headerText.textContent = data.assistantName || data.name || 'Chat';
      applyColor(data.color || '#6366f1');
      if (data.greeting) addMsg(data.greeting, 'out');
      loadHistory();
    })
    .catch(function () {
      headerText.textContent = 'Chat';
      applyColor('#6366f1');
    });
})();
