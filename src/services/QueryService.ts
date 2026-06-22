import {
  PurchaseRecord,
  AnnualSummary,
  DiseaseSummary,
  MedicineSummary,
  InstitutionSummary,
  RecordStatus,
  CalculationResult,
} from "../types";
import { repository } from "../repository/DataRepository";

export class QueryService {
  private repository = repository;

  getReimbursementTrajectory(insuredPersonId: string): CalculationResult[] {
    const records =
      this.repository.getPurchaseRecordsByInsuredPerson(insuredPersonId);
    const results: CalculationResult[] = [];

    for (const record of records) {
      if (record.calculationResult) {
        const result = { ...record.calculationResult };

        if (record.status === RecordStatus.REFUNDED) {
          result.nonReimbursableReasons = [
            ...result.nonReimbursableReasons,
            "已退费",
          ];
        } else if (record.status === RecordStatus.REVERSED) {
          result.nonReimbursableReasons = [
            ...result.nonReimbursableReasons,
            "已红冲",
          ];
        }

        results.push(result);
      }
    }

    return results;
  }

  getAnnualSummary(insuredPersonId: string): AnnualSummary {
    const records =
      this.repository.getActiveRecordsByInsuredPerson(insuredPersonId);
    let totalAmount = 0;
    let reimbursableAmount = 0;
    let selfPayAmount = 0;
    let recordCount = 0;

    for (const record of records) {
      if (record.calculationResult) {
        totalAmount += record.calculationResult.totalAmount;
        reimbursableAmount += record.calculationResult.reimbursableAmount;
        selfPayAmount += record.calculationResult.selfPayAmount;
        recordCount++;
      }
    }

    return {
      totalAmount: Math.round(totalAmount * 100) / 100,
      reimbursableAmount: Math.round(reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(selfPayAmount * 100) / 100,
      recordCount,
    };
  }

  getDiseaseSummary(insuredPersonId: string): DiseaseSummary[] {
    const records =
      this.repository.getActiveRecordsByInsuredPerson(insuredPersonId);
    const diseaseMap = new Map<string, DiseaseSummary>();

    for (const record of records) {
      if (!record.calculationResult) continue;

      const existing = diseaseMap.get(record.diseaseId);
      if (existing) {
        existing.totalAmount += record.calculationResult.totalAmount;
        existing.reimbursableAmount +=
          record.calculationResult.reimbursableAmount;
        existing.selfPayAmount += record.calculationResult.selfPayAmount;
        existing.recordCount++;
      } else {
        diseaseMap.set(record.diseaseId, {
          diseaseId: record.diseaseId,
          diseaseName: record.diseaseName,
          totalAmount: record.calculationResult.totalAmount,
          reimbursableAmount: record.calculationResult.reimbursableAmount,
          selfPayAmount: record.calculationResult.selfPayAmount,
          recordCount: 1,
        });
      }
    }

    return Array.from(diseaseMap.values()).map((d) => ({
      ...d,
      totalAmount: Math.round(d.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(d.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(d.selfPayAmount * 100) / 100,
    }));
  }

  getMedicineSummary(insuredPersonId: string): MedicineSummary[] {
    const records =
      this.repository.getActiveRecordsByInsuredPerson(insuredPersonId);
    const medicineMap = new Map<string, MedicineSummary>();

    for (const record of records) {
      if (!record.calculationResult) continue;

      for (let i = 0; i < record.items.length; i++) {
        const item = record.items[i];
        const detail = record.calculationResult.details[i];
        const existing = medicineMap.get(item.medicineId);

        if (existing) {
          existing.totalQuantity += item.quantity;
          existing.totalAmount += item.totalAmount;
          existing.reimbursableAmount += detail?.reimbursableAmount || 0;
          existing.selfPayAmount += detail?.selfPayAmount || 0;
        } else {
          medicineMap.set(item.medicineId, {
            medicineId: item.medicineId,
            medicineName: item.medicineName,
            totalQuantity: item.quantity,
            totalAmount: item.totalAmount,
            reimbursableAmount: detail?.reimbursableAmount || 0,
            selfPayAmount: detail?.selfPayAmount || 0,
          });
        }
      }
    }

    return Array.from(medicineMap.values()).map((m) => ({
      ...m,
      totalAmount: Math.round(m.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(m.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(m.selfPayAmount * 100) / 100,
    }));
  }

  getInstitutionSummary(insuredPersonId: string): InstitutionSummary[] {
    const records =
      this.repository.getActiveRecordsByInsuredPerson(insuredPersonId);
    const institutionMap = new Map<string, InstitutionSummary>();

    for (const record of records) {
      if (!record.calculationResult) continue;

      const existing = institutionMap.get(record.institutionId);
      if (existing) {
        existing.totalAmount += record.calculationResult.totalAmount;
        existing.reimbursableAmount +=
          record.calculationResult.reimbursableAmount;
        existing.selfPayAmount += record.calculationResult.selfPayAmount;
        existing.recordCount++;
      } else {
        institutionMap.set(record.institutionId, {
          institutionId: record.institutionId,
          institutionName: record.institutionName,
          institutionType: record.channelType,
          totalAmount: record.calculationResult.totalAmount,
          reimbursableAmount: record.calculationResult.reimbursableAmount,
          selfPayAmount: record.calculationResult.selfPayAmount,
          recordCount: 1,
        });
      }
    }

    return Array.from(institutionMap.values()).map((i) => ({
      ...i,
      totalAmount: Math.round(i.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(i.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(i.selfPayAmount * 100) / 100,
    }));
  }

  getAllRecords(): PurchaseRecord[] {
    return this.repository.getAllPurchaseRecords();
  }

  getInsuredPerson(id: string) {
    return this.repository.getInsuredPerson(id);
  }
}

export const queryService = new QueryService();
