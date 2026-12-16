/**
 * One lesson in plain words (LEARNING §4, F-S7-03): the counts sentence, its label (Too early to
 * tell / Directional / Lesson, "our estimate" when judgment-based) and the suggested change.
 * Rates are never shown without their count; the sentence carries the count.
 */
import type { LessonView } from "@/lib/learning/weekly";

export function lessonLabel(l: LessonView): string {
  return l.ourEstimate && l.label ? `${l.label} (our estimate)` : l.label;
}

export function LessonItem({ lesson }: { lesson: LessonView }) {
  return (
    <li className="lesson wrap">
      <span>{lesson.sentence}</span> {lesson.label ? <span className="muted">{lessonLabel(lesson)}</span> : null}
      {lesson.suggestion ? <span className="lesson-suggest">Suggest: {lesson.suggestion}.</span> : null}
    </li>
  );
}
