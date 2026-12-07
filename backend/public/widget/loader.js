(function () {
  if (window.__sheuliWidget) return;
  window.__sheuliWidget = true;

  var script = document.currentScript;
  var widgetId = script && script.getAttribute('data-widget-id');
  if (!widgetId) return;
  var base = script.src.replace(/\/widget\/loader\.js.*$/, '');

  function newVisitor() {
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  var visitorId;
  try {
    visitorId = localStorage.getItem('sheuli_visitor') || newVisitor();
    localStorage.setItem('sheuli_visitor', visitorId);
  } catch (e) {
    visitorId = newVisitor();
  }

  function el(tag, style, text) {
    var node = document.createElement(tag);
    if (style) node.style.cssText = style;
    if (text) node.textContent = text;
    return node;
  }

  function start(cfg) {
    var color = cfg.color || '#6366f1';
    var root = el('div', 'position:fixed;right:20px;bottom:20px;z-index:2147483000;font:14px/1.4 system-ui,sans-serif');
    var panel = el('div', 'display:none;flex-direction:column;position:absolute;right:0;bottom:70px;width:340px;max-width:calc(100vw - 40px);height:460px;max-height:calc(100vh - 110px);background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,.22)');
    var header = el('div', 'padding:14px 16px;color:#fff;font-weight:600;background:' + color, cfg.assistantName || cfg.name);
    var list = el('div', 'flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#f9fafb');
    var status = el('div', 'padding:0 14px 6px;font-size:12px;color:#6b7280;background:#f9fafb');
    status.setAttribute('role', 'status');
    var form = el('form', 'display:flex;gap:8px;margin:0;padding:10px;border-top:1px solid #e5e7eb');
    var file = el('input', 'display:none');
    file.type = 'file';
    file.accept = 'image/jpeg,image/png,image/webp';
    var attach = el('button', 'border:1px solid #d1d5db;border-radius:8px;padding:0 9px;background:#fff;cursor:pointer', '📎');
    attach.type = 'button';
    attach.setAttribute('aria-label', 'ছবি যোগ করুন');
    attach.title = 'ছবি যোগ করুন বা বদলান';
    var selection = el('div', 'display:none;align-items:center;gap:8px;padding:0 12px;color:#374151');
    var filename = el('span', 'flex:1;overflow-wrap:anywhere');
    var remove = el('button', 'border:0;padding:5px;color:#374151;background:#fff;cursor:pointer', 'সরান');
    remove.type = 'button';
    selection.appendChild(filename);
    selection.appendChild(remove);
    var input = el('input', 'flex:1;min-width:0;border:1px solid #d1d5db;border-radius:8px;padding:9px 12px;font-size:16px;color:#111;background:#fff');
    input.placeholder = 'মেসেজ লিখুন...';
    input.maxLength = 2000;
    var send = el('button', 'border:0;border-radius:8px;padding:0 16px;color:#fff;font-weight:600;cursor:pointer;background:' + color, 'পাঠান');
    send.type = 'submit';
    var bubble = el('button', 'width:56px;height:56px;border:0;border-radius:50%;color:#fff;font-size:24px;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.25);background:' + color, '💬');
    bubble.type = 'button';
    bubble.setAttribute('aria-label', 'Chat');

    form.appendChild(file);
    form.appendChild(attach);
    form.appendChild(input);
    form.appendChild(send);
    [header, list, status, selection, form].forEach(function (n) { panel.appendChild(n); });
    root.appendChild(panel);
    root.appendChild(bubble);
    document.body.appendChild(root);

    var shown = null;
    var waitingUntil = 0;
    var timer = null;
    var sending = false;
    var sendError = '';

    function showSelection() {
      var photo = file.files[0];
      selection.style.display = photo ? 'flex' : 'none';
      filename.textContent = photo ? photo.name : '';
    }

    attach.addEventListener('click', function () { file.click(); });
    remove.addEventListener('click', function () { file.value = ''; showSelection(); });
    file.addEventListener('change', function () {
      sendError = '';
      if (file.files[0] && file.files[0].size > 4 * 1024 * 1024) {
        file.value = '';
        sendError = 'ছবি ৪ এমবির মধ্যে হতে হবে।';
      }
      status.textContent = sendError;
      showSelection();
    });

    function readPhoto(photo) {
      if (!photo) return Promise.resolve(undefined);
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(reader.result.split(',')[1]); };
        reader.onerror = reader.onabort = reject;
        reader.readAsDataURL(photo);
      });
    }

    function add(text, mine, media) {
      var box = el('div', 'max-width:82%;padding:8px 12px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere;' +
        (mine ? 'align-self:flex-end;background:#e5e7eb;color:#111' : 'align-self:flex-start;color:#fff;background:' + color), media ? '' : text);
      if (media) {
        var photo = /\.(jpg|png|webp)$/.test(media);
        var node = el(photo ? 'img' : 'audio', photo ? 'display:block;width:220px;max-width:100%;border-radius:8px' : 'display:block;width:220px;max-width:100%');
        if (photo) {
          node.alt = 'ছবি';
          node.onload = function () { list.scrollTop = list.scrollHeight; };
          node.onerror = function () { node.replaceWith(el('div', '', 'ছবি লোড হয়নি।')); };
        } else node.controls = true;
        node.src = base + '/widget/media/' + widgetId + '/' + visitorId + '/' + media;
        box.appendChild(node);
        if (photo && text) box.appendChild(el('div', 'margin-top:4px', text));
      }
      list.appendChild(box);
    }

    function render(messages) {
      var key = JSON.stringify(messages);
      if (key === shown) return;
      shown = key;
      list.textContent = '';
      if (cfg.greeting) add(cfg.greeting, false);
      messages.forEach(function (m) { add(m.body, m.direction === 'in', m.media); });
      list.scrollTop = list.scrollHeight;
      var last = messages[messages.length - 1];
      if (last && last.direction === 'out') waitingUntil = 0;
    }

    function refresh() {
      return fetch(base + '/widget/history/' + widgetId + '/' + visitorId)
        .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function (data) { render(data.messages || []); })
        .catch(function () {});
    }

    // Fast while an answer is due, slow otherwise, off when the panel is closed.
    function poll() {
      clearTimeout(timer);
      if (panel.style.display === 'none' || document.hidden) return;
      refresh().then(function () {
        var waiting = Date.now() < waitingUntil;
        status.textContent = sendError || (sending ? 'পাঠানো হচ্ছে…' : waiting ? 'লিখছে…' : '');
        clearTimeout(timer);
        timer = setTimeout(poll, waiting ? 3000 : 15000);
      });
    }

    bubble.addEventListener('click', function () {
      var open = panel.style.display === 'none';
      panel.style.display = open ? 'flex' : 'none';
      if (open) { render([]); poll(); input.focus(); } else clearTimeout(timer);
    });
    document.addEventListener('visibilitychange', poll);
    // The business's own chat page starts with the chat open.
    if (script.getAttribute('data-open') === '1') bubble.click();

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = input.value.trim();
      var photo = file.files[0];
      if (sending || (!text && !photo)) return;
      sending = input.disabled = attach.disabled = remove.disabled = send.disabled = true;
      sendError = '';
      status.textContent = 'পাঠানো হচ্ছে…';
      readPhoto(photo).then(function (image) {
        return fetch(base + '/widget/message/' + widgetId, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text, visitorId: visitorId, image: image })
        });
      })
        .then(function (r) {
          if (!r.ok) throw new Error();
          input.value = file.value = '';
          showSelection();
          waitingUntil = Date.now() + 90000;
          shown = null;
        })
        .catch(function () { sendError = 'মেসেজ পাঠানো যায়নি। আবার চেষ্টা করুন।'; })
        .finally(function () {
          sending = input.disabled = attach.disabled = remove.disabled = send.disabled = false;
          status.textContent = sendError;
          poll();
        });
    });
  }

  function boot() {
    fetch(base + '/widget/config/' + widgetId)
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(start)
      .catch(function () {});
  }
  if (document.body) boot();
  else document.addEventListener('DOMContentLoaded', boot);
})();
