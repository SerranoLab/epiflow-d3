// ============================================================================
// titrationIO.js — R47: how the Titration tab reads an API answer and what it
// says about a file's controls. Pure functions, no DOM and no fetch:
// test_titration_tab.R evaluates this file under V8.
// ============================================================================

const TitrationIO = {
  // Turn one HTTP answer into the parsed payload, or throw an Error a person
  // can read. `text` is the raw body. An HTML page (a proxy or static-server
  // error) or an empty body is reported with the status code and the endpoint,
  // never as a JSON parse error; a JSON body with `error` throws that message.
  readResponse(status, statusText, text, path) {
    const where = `POST ${path}`;
    const http = `HTTP ${status}${statusText ? ' ' + statusText : ''}`;
    let data = null;
    try { data = JSON.parse(text); } catch (_) { data = null; }
    if (data === null || typeof data !== 'object') {
      const body = String(text || '').trim();
      const kind = !body ? 'an empty response' : (body[0] === '<' ? 'an HTML page' : 'a response that is not JSON');
      throw new Error(`${where} returned ${kind} (${http}) instead of JSON. The request did not reach the EpiFlow API, or the API failed: check that the API is running and that the page is calling the right address.`);
    }
    const err = Array.isArray(data.error) ? data.error[0] : data.error;
    const ok = status >= 200 && status < 300;
    if (err) throw new Error(ok ? String(err) : `${err} (${http}, ${where})`);
    if (!ok) throw new Error(`${where} failed (${http}).`);
    return data;
  },

  // A request that never got an answer (API down, connection refused).
  networkError(path, base, err) {
    return new Error(`POST ${path} got no answer from the EpiFlow API${base ? ' at ' + base : ''} (${err && err.message ? err.message : 'network error'}). Check that the API is running.`);
  },

  // What /api/controls/detect found, as the status line plus plain notes on
  // what does not apply to this file. `notes` is empty for a titration file
  // with a usable negative.
  controlsStatus(res) {
    const one = v => (Array.isArray(v) ? v[0] : v);
    const list = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
    const c = res.controls || {}, rn = res.recommended_negative || {}, q = res.quality || {};
    const doses = list(res.doses);
    const type = one(rn.type), verdict = one(q.verdict);
    const bits = [`Blank floor: ${one(c.blank) ? 'yes' : 'no'}`, `FMO: ${one(c.fmo) ? 'yes' : 'no'}`];
    if (type && type !== 'none') bits.push(`auto-negative: ${type}${verdict ? ' (' + verdict + ')' : ''}`);
    const notes = [];
    if (doses.length < 2) {
      notes.push(`No concentration series: this file has ${doses.length === 1 ? `one level of "condition" (${doses[0]})` : 'no stained level of "condition"'}, so a titer cannot be recommended. Separation is still scored at that one level.`);
    }
    if (!type || type === 'none') {
      notes.push('No negative population found (no blank, FMO, unstained or apoptotic control): choose a Negative identity yourself, or switch Reference to "Cell cycle", which needs no control.');
    }
    return { text: bits.join('  ·  '), notes };
  },

  // The server's own "not a titration dataset" answers, shown as a statement
  // about the file rather than as a failure.
  notApplicable(message) {
    return /not a titration dataset|No 'condition' column/i.test(String(message || ''));
  },
};

if (typeof module !== 'undefined' && module.exports) module.exports = { TitrationIO };
