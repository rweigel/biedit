// Lazily loads a single shared Pyodide instance from a CDN (on first Run
// click), then executes ```python-run blocks in an isolated namespace.
//
// Self-contained: no jQuery/util dependency, so this file also works when
// embedded verbatim into standalone exported HTML (see html.js).
// util.log relies on its own `this` binding (this.log.currentTime = ...),
// so it must be bound here rather than referenced as a bare function.
let _pyodideLog = (typeof util !== 'undefined')
  ? util.log.bind(util)
  : function () {};

let _pyodidePromise = null;

function loadPyodideOnce() {
  if (_pyodidePromise) {
    return _pyodidePromise;
  }
  _pyodideLog('Loading Pyodide from CDN.', 'pyodideRun', 1);
  _pyodidePromise = new Promise((resolve, reject) => {
    let script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.1/full/pyodide.js';
    script.onload = () => {
      loadPyodide().then(pyodide => {
        _pyodideLog('Pyodide loaded.', 'pyodideRun', 1);
        resolve(pyodide);
      }).catch(reject);
    };
    script.onerror = () => reject(new Error('Failed to load Pyodide from CDN.'));
    document.head.appendChild(script);
  });
  return _pyodidePromise;
}

async function runIsolatedPython(code, outputEl, button) {

  function setOutput(text) {
    outputEl.value = text;
    outputEl.rows = Math.min(5, outputEl.value.split('\n').length);
    outputEl.style.height = '';
    if (outputEl.scrollWidth > outputEl.clientWidth) {
      // Keep the horizontal scrollbar from covering the last visible row.
      const style = getComputedStyle(outputEl);
      const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      const height = outputEl.offsetHeight;
      const scrollbarHeight = height - outputEl.clientHeight - borders;
      if (scrollbarHeight > 0) {
        outputEl.style.height = `${height + scrollbarHeight}px`;
      }
    }
  }

  outputEl.style.display = 'block';
  setOutput('Preparing Python interpreter ...');
  button.disabled = true;

  try {
    let pyodide = await loadPyodideOnce();
    setOutput('');

    let chunks = [];
    let appendChunk = (s) => {
      chunks.push(s);
      setOutput(chunks.join('\n'));
    };
    pyodide.setStdout({batched: appendChunk});
    pyodide.setStderr({batched: appendChunk});

    // Isolated namespace: a fresh globals dict per run, discarded afterward,
    // so blocks do not share state and do not accumulate memory over time.
    let namespace = pyodide.globals.get('dict')();
    try {
      await pyodide.runPythonAsync(code, {globals: namespace});
    } finally {
      namespace.destroy();
    }

    if (chunks.length === 0) {
      setOutput('(No output.)');
    }
  } catch (err) {
    _pyodideLog(err, 'pyodideRun', 1);
    outputEl.style.display = 'block';
    setOutput((outputEl.value ? outputEl.value + '\n' : '')
      + trimToExecFrame(String(err)));
  } finally {
    button.disabled = false;
  }
}

// Pyodide tracebacks start with internal eval_code_async/run_async frames
// before the user's own code, which always appears as `File "<exec>"`.
// Drop everything before that line so only the relevant part is shown.
function trimToExecFrame(message) {
  let idx = message.indexOf('File "<exec>"');
  if (idx === -1) {
    return message;
  }
  let lineStart = message.lastIndexOf('\n', idx) + 1;
  return message.slice(lineStart);
}

// Capture phase so this runs before #display's generic click handler
// (which syncs the Ace cursor to the clicked line) -- clicking into a
// python-run scratch block should not move focus back to the main editor.
document.addEventListener('click', function (e) {
  let staticEl = e.target.closest('.python-run-static');
  if (!staticEl) {
    return;
  }
  e.stopPropagation();
  let codeEl = staticEl.closest('.python-run-pre').querySelector('.python-run-code');
  staticEl.style.display = 'none';
  codeEl.style.display = 'block';
  codeEl.focus();
}, true);

document.addEventListener('click', function (e) {
  let button = e.target.closest('.python-run-button');
  if (!button) {
    return;
  }
  runFromButton(button);
});

// Shift+Enter executes whichever python-run code block is currently
// focused (i.e. the last one clicked into).
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Enter' || !e.shiftKey) {
    return;
  }
  let codeEl = e.target.closest('.python-run-code');
  if (!codeEl) {
    return;
  }
  e.preventDefault();
  let button = codeEl.closest('.python-run-pre').querySelector('.python-run-button');
  runFromButton(button);
});

function runFromButton(button) {
  let codeEl = button.parentElement.querySelector('.python-run-code');
  let outputEl = document.getElementById(button.getAttribute('data-target'));
  runIsolatedPython(codeEl.value, outputEl, button);
}
