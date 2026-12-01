import type { CurriculumPackage } from '../curriculum/types';
import type { CurriculumIndex } from '../curriculum/index';
import type { AssessmentCatalog } from '../assessment/catalog';
import type { AssessmentDefinition } from '../assessment/types';
import type { StudentDatabase } from '../storage/sqlite';
import type { SyntheticIdentityResolver } from '../storage/identity';
import type { LearningService } from '../storage/learningService';
import type { AssessmentService } from '../assessment/service';
import type { CurriculumTeachingService } from '../curriculum/teachingService';

export interface EducationApiServices {
  curriculum: Readonly<CurriculumPackage>;
  index: CurriculumIndex;
  definitions: AssessmentDefinition[];
  assessment: AssessmentCatalog;
  assessmentService: AssessmentService;
  db: StudentDatabase;
  identity: SyntheticIdentityResolver;
  learning: LearningService;
  teacher: CurriculumTeachingService;
  clock: () => number;
}
