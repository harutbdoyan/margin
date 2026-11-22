export type StudyRecord = {
  id: string
  kind: string
  title: string
  author?: string
  origin?: string
  year?: string
  courseId?: string
  previewProgress?: number
  previewTone?: string
  files?: { key: string; name: string; type: string; role: string; previewText?: string }[]
  [key: string]: unknown
}

export const demoCourses: StudyRecord[] = [
  { id: 'demo-cognition', kind: 'course', origin: 'uni', title: 'Cognitive Psychology', author: 'Dr. Emma Wilson', year: 'Fall semester', previewProgress: 68, previewTone: 'blue' },
  { id: 'demo-design', kind: 'course', origin: 'uni', title: 'Design Principles', author: 'Prof. Daniel Chen', year: 'Fall semester', previewProgress: 42, previewTone: 'peach' },
  { id: 'demo-philosophy', kind: 'course', origin: 'uni', title: 'Introduction to Philosophy', author: 'Dr. Sofia Martin', year: 'Fall semester', previewProgress: 25, previewTone: 'sage' },
  { id: 'demo-research', kind: 'course', origin: 'own', title: 'Research Methods', author: 'Independent learning', year: 'Self-paced', previewProgress: 15, previewTone: 'lavender' },
]

const readings = [
  ['Memory & learning', 'Attention and perception', 'Memory is not a recording. It is an active process of encoding, storing, and retrieving information.', 'Spaced practice strengthens long-term recall. Instead of repeating a topic in one session, revisit it across several days.', 'How does retrieval practice differ from simply rereading a chapter?'],
  ['The language of design', 'Balance and visual hierarchy', 'Good design makes relationships visible. Contrast, repetition, alignment, and proximity help us understand what matters.', 'A visual hierarchy guides attention from the most important idea to the supporting details. Begin with meaning, then choose form.', 'Find an everyday interface and identify three decisions that guide your attention.'],
  ['The art of asking questions', 'Ethics and the good life', 'Philosophy begins when we pause to examine the assumptions behind ordinary beliefs.', 'An argument has premises and a conclusion. Evaluating an argument means asking both whether its premises are true and whether its conclusion follows.', 'Can a belief be useful without being true? Write an argument for each side.'],
  ['From question to insight', 'Reading research critically', 'A strong research question is focused, answerable, and meaningful. It connects a gap in what we know to a method for learning more.', 'Distinguish correlation from causation. Look for alternative explanations, sampling limitations, and the operational definitions used in a study.', 'Choose a question you are curious about. How could you investigate it fairly?'],
]

export const demoLibrary: StudyRecord[] = demoCourses.flatMap((course, i) => [
  course,
  ...readings[i].slice(0, 2).map((title, j) => ({
    id: `${course.id}-reading-${j}`,
    kind: 'lecture',
    title,
    author: course.author,
    courseId: course.id,
    number: j + 1,
    files: [{
      key: `${course.id}-file-${j}`,
      name: `${title}.md`,
      type: 'text/markdown',
      role: 'main',
      previewText: `# ${title}\n\n${course.title} · Lecture ${j + 1}\n\n## A starting point\n\n${readings[i][2]}\n\n## The bigger picture\n\n${readings[i][3]}\n\n> Learning is not about collecting facts. It is about making connections.\n\n## Put it into practice\n\n${readings[i][4]}\n\n### A moment to reflect\n\n- What is the most important idea in this reading?\n- How does it connect to something you already know?\n- What would you like to explore next?\n\n---\n\n*This is a sample reading in your preview workspace. Add your own course materials to make this space yours.*`,
    }],
  })),
])

export const demoNotes = [
  { id: 1, title: 'How we remember', course: 'Cognitive Psychology', tone: 'blue', text: 'Encoding → storage → retrieval. The more connections we make, the stronger the memory becomes.', date: 'Edited 20 min ago' },
  { id: 2, title: 'Less, but better', course: 'Design Principles', tone: 'peach', text: 'Hierarchy is about making choices. If everything stands out, nothing does. Let the important things breathe.', date: 'Edited yesterday' },
  { id: 3, title: 'The Socratic method', course: 'Introduction to Philosophy', tone: 'sage', text: 'Ask a question. Examine the answer. Question the assumptions. Curiosity is a practice, not a destination.', date: 'Edited yesterday' },
]

export const flashcards = [
  { course: 'Cognitive Psychology', question: 'What are the three stages of memory?', answer: 'Encoding, storage, and retrieval. Information is transformed, retained over time, and then brought back into awareness.' },
  { course: 'Design Principles', question: 'What is visual hierarchy?', answer: 'The arrangement of elements to communicate their relative importance and guide the order in which we perceive them.' },
  { course: 'Introduction to Philosophy', question: 'What makes an argument valid?', answer: 'An argument is valid when its conclusion must be true if all of its premises are true. Validity concerns structure, not whether the premises are actually true.' },
  { course: 'Research Methods', question: 'Why does correlation not imply causation?', answer: 'Two variables can change together because of coincidence, a third variable, or reverse causality. A relationship alone does not establish cause and effect.' },
]

export function readLibrary(): StudyRecord[] {
  try {
    const saved = localStorage.getItem('tbr.library')
    if (saved) {
      const parsed = JSON.parse(saved)
      if (Array.isArray(parsed) && parsed.every(item => item && typeof item.id === 'string' && typeof item.title === 'string')) return parsed
    }
  } catch { /* A blocked storage area still allows the sample preview. */ }
  return demoLibrary
}

declare global {
  interface Window {
    studyPreviewLibrary?: StudyRecord[]
  }
}
