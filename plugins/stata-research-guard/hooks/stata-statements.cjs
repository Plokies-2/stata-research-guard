"use strict";

// Keep literal spelling, offsets and physical lines. Consumers can inspect a command
// without expanding a macro or mistaking a quoted example for executable code.
const tokens = /\/\*|(?<!\S)\/\/[^\r\n]*|`"[\s\S]*?"'|"[^"\r\n]*"|`[^'\r\n]+'|\$\{[^}\r\n]+\}|\$[A-Za-z_]\w*|\r?\n|[A-Za-z_]\w*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|(?<!\w)\.[a-z]?(?!\w)|==|!=|~=|<=|>=|&&|\|\||\S/gm;

function blockCommentEnd(text, start) {
  const delimiters = /\/\*|\*\//g;
  delimiters.lastIndex = start;
  let depth = 1;
  let match;
  while ((match = delimiters.exec(text))) {
    depth += match[0] === "/*" ? 1 : -1;
    if (depth === 0) return delimiters.lastIndex;
  }
  return text.length;
}

function statements(text, firstLine = 1, markers, comments) {
  const commands = [];
  let command = [];
  let line = firstLine;
  let continued = false;
  let semicolon = false;
  const finish = () => {
    if (command.length) commands.push(command);
    command = [];
  };
  const scanner = new RegExp(tokens);
  let match;
  while ((match = scanner.exec(text))) {
    const raw = match[0];
    if (raw === "/*" || (raw === "*" && !command.length)) {
      // A star comment lasts through the current command delimiter.
      const end = raw === "/*" ? blockCommentEnd(text, scanner.lastIndex)
        : text.indexOf(semicolon ? ";" : "\n", scanner.lastIndex);
      scanner.lastIndex = end < 0 ? text.length : end;
      const comment = text.slice(match.index, scanner.lastIndex);
      if (comments) comments.push({ line, text: comment.trimEnd() });
      line += (comment.match(/\n/g) || []).length;
    } else if (raw.startsWith("//")) {
      continued = raw.startsWith("///");
      if (comments && (!continued || raw.slice(3).trim())) comments.push({ line, text: raw.trimEnd() });
      if (continued && markers && !semicolon) markers.set(line, match.index - text.lastIndexOf("\n", match.index - 1) - 1);
    } else if (match[0].endsWith("\n")) {
      if (command[0]?.text === "#" && command[1]?.text.toLowerCase() === "delimit") {
        semicolon = command[2]?.text === ";";
        command = [];
      } else if (!semicolon && !continued) finish();
      continued = false;
      line += 1;
    } else if (raw === ";" && semicolon && command[0]?.text !== "#") {
      finish();
    } else {
      command.push({ text: raw, line, offset: match.index });
      line += (raw.match(/\n/g) || []).length;
    }
  }
  finish();
  return commands;
}

const estimators = ("regress areg reghdfe xtreg ivreg2 ivregress ivreghdfe xtivreg glm stcox heckman " +
  "logit logistic probit mlogit ologit oprobit tobit poisson nbreg ppmlhdfe qreg xtlogit xtprobit xtpoisson " +
  "didregress xtdidregress csdid jwdid sdid rdrobust").split(" ");

module.exports = { statements, estimators };
