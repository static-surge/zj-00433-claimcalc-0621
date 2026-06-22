export enum InsuranceType {
  RESIDENT = "resident",
  EMPLOYEE = "employee",
}

export enum ChannelType {
  HOSPITAL = "hospital",
  PHARMACY = "pharmacy",
}

export enum RecordStatus {
  NORMAL = "normal",
  REFUNDED = "refunded",
  REVERSED = "reversed",
}

export interface Disease {
  id: string;
  name: string;
  code: string;
  category: string;
}

export interface DiseaseRecord {
  diseaseId: string;
  diseaseName: string;
  registeredAt: string;
  isActive: boolean;
}

export interface InsuredPerson {
  id: string;
  name: string;
  idCard: string;
  insuranceType: InsuranceType;
  annualReimbursedAmount: number;
  annualDeductiblePaid: number;
  diseaseRecords: DiseaseRecord[];
  annualLimit: number;
  deductible: number;
  reimbursementRatio: number;
}

export interface MedicineCatalog {
  id: string;
  name: string;
  code: string;
  specification: string;
  unit: string;
  price: number;
  isSinglePayment: boolean;
  effectiveDate: string;
  expiryDate: string;
  applicableDiseases: string[];
  allowedInstitutions: string[];
  reimbursementRatio: number;
}

export interface MedicalInstitution {
  id: string;
  name: string;
  code: string;
  type: ChannelType;
  level: string;
  isDesignated: boolean;
}

export interface PurchaseItem {
  medicineId: string;
  medicineName: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
}

export interface PurchaseRecord {
  id: string;
  insuredPersonId: string;
  institutionId: string;
  institutionName: string;
  channelType: ChannelType;
  purchaseDate: string;
  diseaseId: string;
  diseaseName: string;
  items: PurchaseItem[];
  totalAmount: number;
  status: RecordStatus;
  originalRecordId?: string;
  createdAt: string;
  calculationResult?: CalculationResult;
}

export interface ReimbursementDetail {
  medicineId: string;
  medicineName: string;
  totalAmount: number;
  baseReimbursableAmount: number;
  reimbursableAmount: number;
  selfPayAmount: number;
  nonReimbursableAmount: number;
  nonReimbursableReasons: string[];
  isSinglePayment: boolean;
  reimbursementRatio: number;
}

export interface CalculationResult {
  recordId: string;
  insuredPersonId: string;
  insuredPersonName: string;
  purchaseDate: string;
  institutionName: string;
  diseaseName: string;
  totalAmount: number;
  deductibleAmount: number;
  annualDeductiblePaid: number;
  deductibleRemaining: number;
  reimbursableAmount: number;
  selfPayAmount: number;
  nonReimbursableAmount: number;
  annualLimitRemaining: number;
  annualReimbursedAfter: number;
  details: ReimbursementDetail[];
  nonReimbursableReasons: string[];
  isSuccess: boolean;
}

export interface AnnualSummary {
  totalAmount: number;
  reimbursableAmount: number;
  selfPayAmount: number;
  recordCount: number;
}

export interface DiseaseSummary {
  diseaseId: string;
  diseaseName: string;
  totalAmount: number;
  reimbursableAmount: number;
  selfPayAmount: number;
  recordCount: number;
}

export interface MedicineSummary {
  medicineId: string;
  medicineName: string;
  totalQuantity: number;
  totalAmount: number;
  reimbursableAmount: number;
  selfPayAmount: number;
}

export interface InstitutionSummary {
  institutionId: string;
  institutionName: string;
  institutionType: ChannelType;
  totalAmount: number;
  reimbursableAmount: number;
  selfPayAmount: number;
  recordCount: number;
}

export enum SimulationPlanActionType {
  PURCHASE = "purchase",
  REFUND = "refund",
}

export interface SimulationPlanPurchaseAction {
  type: SimulationPlanActionType.PURCHASE;
  institutionId: string;
  diseaseId: string;
  items: PurchaseItem[];
  purchaseDate: string;
  channelType: ChannelType;
}

export interface SimulationPlanRefundAction {
  type: SimulationPlanActionType.REFUND;
  targetStepIndex: number;
  refundDate: string;
}

export type SimulationPlanAction =
  | SimulationPlanPurchaseAction
  | SimulationPlanRefundAction;

export interface SimulationPlan {
  id: string;
  insuredPersonId: string;
  name: string;
  actions: SimulationPlanAction[];
  createdAt: string;
}

export interface CalculationStateSnapshot {
  annualDeductiblePaid: number;
  annualReimbursedAmount: number;
  annualLimitRemaining: number;
}

export interface SimulationStepResult {
  stepIndex: number;
  action: SimulationPlanAction;
  actionDescription: string;
  stateBefore: CalculationStateSnapshot;
  calculationResult: CalculationResult | null;
  stateAfter: CalculationStateSnapshot;
  deltaDeductible: number;
  deltaReimbursed: number;
  notes: string[];
  isSuccess: boolean;
  errorMessage?: string;
}

export interface SimulationResult {
  planId: string;
  planName: string;
  insuredPersonId: string;
  insuredPersonName: string;
  annualLimit: number;
  deductible: number;
  reimbursementRatio: number;
  steps: SimulationStepResult[];
  initialState: CalculationStateSnapshot;
  finalState: CalculationStateSnapshot;
  trajectory: CalculationResult[];
  annualSummary: AnnualSummary;
  diseaseSummary: DiseaseSummary[];
  medicineSummary: MedicineSummary[];
  institutionSummary: InstitutionSummary[];
  totalSteps: number;
  successSteps: number;
  failedSteps: number;
}
