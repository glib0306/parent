import type {
  AiModelCatalogue,
  AiStudentAnalysis,
  ClassAnalytics,
  GenerateRecommendationsResponse,
  LearningRisk,
  PerformancePrediction,
  Recommendation,
  ReviewRecommendationRequest,
} from '@/interfaces';
import { apiGet, apiPost, apiPut } from './api';

/** All AI output is advisory (FR-193/194) and must be labelled as an estimate in the UI. */
export const aiService = {
  studentAnalysis: (studentId: number) => apiGet<AiStudentAnalysis>(`/ai/student-analysis/${studentId}`),
  learningRisk: (studentId: number) => apiGet<LearningRisk>(`/ai/learning-risks/${studentId}`),
  predictPerformance: (studentId: number) => apiPost<PerformancePrediction>('/ai/predict-performance', { studentId }),
  recommendations: (studentId: number) => apiGet<Recommendation[]>(`/ai/recommendations/${studentId}`),
  generate: (studentId: number) =>
    apiPost<GenerateRecommendationsResponse>(`/ai/recommendations/${studentId}/generate`),
  review: (recommendationId: number, body: ReviewRecommendationRequest) =>
    apiPut<Recommendation>(`/ai/recommendations/review/${recommendationId}`, body),
  classAnalytics: (classSectionId: number) => apiGet<ClassAnalytics>(`/ai/class-analytics/${classSectionId}`),
  models: () => apiGet<AiModelCatalogue>('/ai/models'),
};
