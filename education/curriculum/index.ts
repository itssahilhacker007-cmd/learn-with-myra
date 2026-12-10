import { admittedCatalogs, isIngestedSnapshot } from './ingest';
import type { CurriculumPackage, CurriculumSnapshot, KnowledgeRecord, RetrievalQuery } from './types';
import { CurriculumValidationError } from './validate';

export type IndexDimension = 'subject' | 'chapter' | 'topic' | 'concept' | 'objective' | 'language' | 'kind';
type Subject = CurriculumPackage['subjects'][number];
type Chapter = CurriculumPackage['chapters'][number];
type Topic = CurriculumPackage['topics'][number];
type Concept = CurriculumPackage['concepts'][number];
type Objective = CurriculumPackage['objectives'][number];

function add(map: Map<string, KnowledgeRecord[]>, key: string, record: KnowledgeRecord): void {
  const list = map.get(key) ?? [];
  list.push(record);
  map.set(key, list);
}

/** Read-only development/production snapshot. Returned records are always copies. */
export class CurriculumIndex {
  readonly #catalogs: ReturnType<typeof admittedCatalogs>;
  readonly #pkg: CurriculumPackage;
  readonly #lookup: Record<IndexDimension, Map<string, KnowledgeRecord[]>>;
  readonly #trust: CurriculumSnapshot['trust'];
  readonly #digest: string;
  readonly #publicationId: string;

  constructor(snapshot: CurriculumSnapshot) {
    if (!isIngestedSnapshot(snapshot)) throw new CurriculumValidationError('index', 'snapshot was not issued by ingestion');
    this.#pkg = structuredClone(snapshot.package) as CurriculumPackage;
    this.#catalogs = admittedCatalogs(snapshot);
    this.#trust = snapshot.trust;
    this.#digest = snapshot.digest;
    this.#publicationId = snapshot.publicationId;
    this.#lookup = {
      subject: new Map(), chapter: new Map(), topic: new Map(), concept: new Map(),
      objective: new Map(), language: new Map(), kind: new Map(),
    };
    const chapterById = new Map(this.#pkg.chapters.map((item) => [item.chapterId, item]));
    const topicById = new Map(this.#pkg.topics.map((item) => [item.topicId, item]));
    for (const record of this.#pkg.records) {
      const chapter = chapterById.get(topicById.get(record.topicId)!.chapterId)!;
      add(this.#lookup.subject, chapter.subjectId, record);
      add(this.#lookup.chapter, chapter.chapterId, record);
      add(this.#lookup.topic, record.topicId, record);
      for (const id of record.conceptIds) add(this.#lookup.concept, id, record);
      for (const id of record.objectiveIds) add(this.#lookup.objective, id, record);
      add(this.#lookup.language, record.language, record);
      add(this.#lookup.kind, record.kind, record);
    }
  }

  get trust(): CurriculumSnapshot['trust'] { return this.#trust; }
  get packageId(): string { return this.#pkg.packageId; }
  get contentVersion(): string { return this.#pkg.contentVersion; }
  get digest(): string { return this.#digest; }
  get publicationId(): string { return this.#publicationId; }

  recordsFor(dimension: IndexDimension, key: string): KnowledgeRecord[] {
    return structuredClone(this.#lookup[dimension].get(key) ?? []);
  }
  instructionalCatalogs() { return this.#catalogs; }
  instruction() { return structuredClone(this.#pkg.instruction); }
  source(sourceId: string): CurriculumPackage['sourceCatalog'][number] | undefined {
    const value = this.#pkg.sourceCatalog.find((item) => item.sourceId === sourceId);
    return value ? structuredClone(value) : undefined;
  }
  conceptsFor(topicId: string): Concept[] { return structuredClone(this.#pkg.concepts.filter((item) => item.topicId === topicId)); }
  objectivesFor(topicId: string): Objective[] { return structuredClone(this.#pkg.objectives.filter((item) => item.topicId === topicId)); }

  scope(query: Pick<RetrievalQuery, 'subjectId' | 'chapterId' | 'topicId' | 'conceptId' | 'objectiveId'>): {
    subject: Subject; chapter: Chapter; topic: Topic; concept?: Concept; objective?: Objective;
  } {
    const subject = this.#pkg.subjects.find((item) => item.subjectId === query.subjectId);
    const chapter = this.#pkg.chapters.find((item) => item.chapterId === query.chapterId);
    const topic = this.#pkg.topics.find((item) => item.topicId === query.topicId);
    if (!subject || !chapter || !topic || chapter.subjectId !== subject.subjectId || topic.chapterId !== chapter.chapterId) {
      throw new CurriculumValidationError('retrieval.scope', 'subject, chapter and topic do not form an authorized chain');
    }
    const concept = query.conceptId ? this.#pkg.concepts.find((item) => item.conceptId === query.conceptId) : undefined;
    const objective = query.objectiveId ? this.#pkg.objectives.find((item) => item.objectiveId === query.objectiveId) : undefined;
    if ((query.conceptId && (!concept || concept.topicId !== topic.topicId))
      || (query.objectiveId && (!objective || objective.topicId !== topic.topicId))
      || (concept && objective && !concept.objectiveIds.includes(objective.objectiveId))) {
      throw new CurriculumValidationError('retrieval.scope', 'concept or objective is outside the authorized topic');
    }
    return structuredClone({ subject, chapter, topic, ...(concept ? { concept } : {}), ...(objective ? { objective } : {}) });
  }
}
