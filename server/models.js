// Which Claude model and effort each feature uses. The browser only names the task;
// the server picks the model, so a page can never choose a more expensive one.
// You can override any task in the app under Account → Models.
export const MODELS = {
  "claude-opus-5-5":   { label: "Opus 5.5",   in: 4.00, out: 20.00, cacheRead: 0.20 },
  "claude-sonnet-5-5": { label: "Sonnet 5.5", in: 2.00, out: 10.00, cacheRead: 0.10 },
  "claude-haiku-5-5":  { label: "Haiku 5.5",  in: 0.10, out: 0.50,  cacheRead: 0.01 }
};
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export const TASKS = {
  // Teaching: quality first
  chat:           { label: "Ask AI (chat)",                     model: "claude-opus-5-5",   effort: "high" },
  explainMark:    { label: "Explain a mark (short answer)",     model: "claude-sonnet-5-5", effort: "medium" },
  explainMore:    { label: "Explain a mark: More",              model: "claude-opus-5-5",   effort: "high" },
  materials:      { label: "Study materials (sheets, exercises)", model: "claude-opus-5-5", effort: "high" },
  quiz:           { label: "Quiz",                              model: "claude-opus-5-5",   effort: "high" },
  similarQuiz:    { label: "Similar quiz",                      model: "claude-opus-5-5",   effort: "medium" },
  scheduleImport: { label: "Read your timetable files",         model: "claude-opus-5-5",   effort: "high" },
  programImport:  { label: "Read your study program files",     model: "claude-opus-5-5",   effort: "high" },
  // Careful but bounded
  markNote:       { label: "Write a note on a mark",            model: "claude-sonnet-5-5", effort: "medium" },
  defSheet:       { label: "Definitions sheet",                 model: "claude-sonnet-5-5", effort: "high" },
  readPages:      { label: "Read many pages (transcribe)",      model: "claude-sonnet-5-5", effort: "medium" },
  timetable:      { label: "Timetable update",                  model: "claude-sonnet-5-5", effort: "high" },
  topics:         { label: "Topics from slide headers",         model: "claude-sonnet-5-5", effort: "medium" },
  // New lectures: title and the section they belong to. Picking the section takes judgment, so a strong model
  lectureDetails: { label: "New lecture: title and section",    model: "claude-opus-5-5",   effort: "medium" },
  importDetails:  { label: "eLearning import: titles and sections", model: "claude-opus-5-5", effort: "medium" },
  // Simple extraction: fast and cheap

  courseDetails:  { label: "New course details",                model: "claude-haiku-5-5",  effort: "low" },
  fileDetails:    { label: "File details and cover style",      model: "claude-haiku-5-5",  effort: "low" },
  sizeCheck:      { label: "File size check",                   model: "claude-haiku-5-5",  effort: "low" },
  // Anything not tagged, and the JSON repair pass
  other:          { label: "Other",                             model: "claude-sonnet-5-5", effort: "medium" },
  jsonRepair:     { label: "JSON repair (internal)",            model: "claude-haiku-5-5",  effort: "low" }
};

// prefs: { [task]: { model, effort } } saved per user; invalid values fall back to the default
export function routeFor(task, prefs) {
  const key = typeof task === "string" && Object.hasOwn(TASKS, task) ? task : "other";
  const base = TASKS[key];
  const p = (prefs && typeof prefs === "object" && Object.hasOwn(prefs, key) && prefs[key]) || {};
  return {
    task: key,
    model: typeof p.model === "string" && Object.hasOwn(MODELS, p.model) ? p.model : base.model,
    effort: EFFORTS.includes(p.effort) ? p.effort : base.effort
  };
}

export function costUSD(model, usage) {
  const m = typeof model === "string" && Object.hasOwn(MODELS, model) ? MODELS[model] : null;
  if (!m || !usage) return 0;
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25;
  return (inTok * m.in + (usage.cache_read_input_tokens || 0) * m.cacheRead + (usage.output_tokens || 0) * m.out) / 1e6;
}
