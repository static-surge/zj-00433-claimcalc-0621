import {
  PurchaseRecord,
  PurchaseItem,
  CalculationResult,
  RecordStatus,
  ChannelType,
} from "../types";
import { repository } from "../repository/DataRepository";
import { claimEngine } from "../engine/ClaimCalculationEngine";

export class ClaimService {
  private repository = repository;
  private engine = claimEngine;

  registerPurchase(
    insuredPersonId: string,
    institutionId: string,
    diseaseId: string,
    items: PurchaseItem[],
    purchaseDate: string,
    channelType: ChannelType,
  ): CalculationResult {
    const recordId = this.generateRecordId();
    const institution = this.repository.getInstitution(institutionId);

    const result = this.engine.calculate(
      recordId,
      insuredPersonId,
      institutionId,
      diseaseId,
      items,
      purchaseDate,
    );

    if (!result.isSuccess) {
      return result;
    }

    const record: PurchaseRecord = {
      id: recordId,
      insuredPersonId,
      institutionId,
      institutionName: institution?.name || "",
      channelType,
      purchaseDate,
      diseaseId,
      diseaseName: result.diseaseName,
      items,
      totalAmount: result.totalAmount,
      status: RecordStatus.NORMAL,
      createdAt: new Date().toISOString(),
      calculationResult: result,
    };

    this.repository.addPurchaseRecord(record);
    this.updatePersonAnnualAmount(insuredPersonId, result);

    return result;
  }

  refund(recordId: string): CalculationResult | null {
    const originalRecord = this.repository.getPurchaseRecord(recordId);
    if (!originalRecord || originalRecord.status !== RecordStatus.NORMAL) {
      return null;
    }

    const person = this.repository.getInsuredPerson(
      originalRecord.insuredPersonId,
    );
    if (!person) {
      return null;
    }

    const originalResult = originalRecord.calculationResult;
    if (!originalResult) {
      return null;
    }

    person.annualReimbursedAmount = Math.max(
      0,
      Math.round(
        (person.annualReimbursedAmount - originalResult.reimbursableAmount) *
          100,
      ) / 100,
    );

    person.annualDeductiblePaid = Math.max(
      0,
      Math.round(
        (person.annualDeductiblePaid - originalResult.deductibleAmount) * 100,
      ) / 100,
    );

    this.repository.updateInsuredPerson(person);

    originalRecord.status = RecordStatus.REFUNDED;
    this.repository.addPurchaseRecord(originalRecord);

    const refundItems: PurchaseItem[] = originalRecord.items.map((item) => ({
      ...item,
      quantity: -item.quantity,
      totalAmount: -item.totalAmount,
    }));

    const refundDetails = originalResult.details.map((d) => ({
      ...d,
      totalAmount: -d.totalAmount,
      reimbursableAmount: -d.reimbursableAmount,
      selfPayAmount: -d.selfPayAmount,
      nonReimbursableAmount: -d.nonReimbursableAmount,
    }));

    const refundRecordId = this.generateRecordId();
    const refundResult: CalculationResult = {
      ...originalResult,
      recordId: refundRecordId,
      totalAmount: -originalResult.totalAmount,
      deductibleAmount: -originalResult.deductibleAmount,
      deductibleRemaining: person.annualDeductiblePaid,
      reimbursableAmount: -originalResult.reimbursableAmount,
      selfPayAmount: -originalResult.selfPayAmount,
      nonReimbursableAmount: -originalResult.nonReimbursableAmount,
      annualReimbursedAfter: person.annualReimbursedAmount,
      annualLimitRemaining: person.annualLimit - person.annualReimbursedAmount,
      details: refundDetails,
      nonReimbursableReasons: ["退费冲正"],
    };

    const refundRecord: PurchaseRecord = {
      id: refundRecordId,
      insuredPersonId: originalRecord.insuredPersonId,
      institutionId: originalRecord.institutionId,
      institutionName: originalRecord.institutionName,
      channelType: originalRecord.channelType,
      purchaseDate: new Date().toISOString().split("T")[0],
      diseaseId: originalRecord.diseaseId,
      diseaseName: originalRecord.diseaseName,
      items: refundItems,
      totalAmount: -originalRecord.totalAmount,
      status: RecordStatus.REFUNDED,
      originalRecordId: originalRecord.id,
      createdAt: new Date().toISOString(),
      calculationResult: refundResult,
    };
    this.repository.addPurchaseRecord(refundRecord);

    return refundResult;
  }

  reverse(recordId: string): CalculationResult | null {
    const originalRecord = this.repository.getPurchaseRecord(recordId);
    if (!originalRecord || originalRecord.status !== RecordStatus.NORMAL) {
      return null;
    }

    const person = this.repository.getInsuredPerson(
      originalRecord.insuredPersonId,
    );
    if (!person) {
      return null;
    }

    const originalResult = originalRecord.calculationResult;
    if (!originalResult) {
      return null;
    }

    person.annualReimbursedAmount = Math.max(
      0,
      Math.round(
        (person.annualReimbursedAmount - originalResult.reimbursableAmount) *
          100,
      ) / 100,
    );
    person.annualDeductiblePaid = Math.max(
      0,
      Math.round(
        (person.annualDeductiblePaid - originalResult.deductibleAmount) * 100,
      ) / 100,
    );
    this.repository.updateInsuredPerson(person);

    originalRecord.status = RecordStatus.REVERSED;
    this.repository.addPurchaseRecord(originalRecord);

    const reverseDetails = originalResult.details.map((d) => ({
      ...d,
      totalAmount: -d.totalAmount,
      reimbursableAmount: -d.reimbursableAmount,
      selfPayAmount: -d.selfPayAmount,
      nonReimbursableAmount: -d.nonReimbursableAmount,
    }));

    return {
      ...originalResult,
      totalAmount: -originalResult.totalAmount,
      deductibleAmount: -originalResult.deductibleAmount,
      deductibleRemaining: person.annualDeductiblePaid,
      reimbursableAmount: -originalResult.reimbursableAmount,
      selfPayAmount: -originalResult.selfPayAmount,
      nonReimbursableAmount: -originalResult.nonReimbursableAmount,
      annualReimbursedAfter: person.annualReimbursedAmount,
      annualLimitRemaining: person.annualLimit - person.annualReimbursedAmount,
      details: reverseDetails,
      nonReimbursableReasons: ["红冲撤销"],
    };
  }

  private updatePersonAnnualAmount(
    insuredPersonId: string,
    result: CalculationResult,
  ): void {
    const person = this.repository.getInsuredPerson(insuredPersonId);
    if (!person) return;

    person.annualReimbursedAmount =
      Math.round(
        (person.annualReimbursedAmount + result.reimbursableAmount) * 100,
      ) / 100;
    person.annualDeductiblePaid =
      Math.round(
        (person.annualDeductiblePaid + result.deductibleAmount) * 100,
      ) / 100;

    this.repository.updateInsuredPerson(person);
  }

  private generateRecordId(): string {
    return (
      "REC" + Date.now() + Math.random().toString(36).substr(2, 6).toUpperCase()
    );
  }
}

export const claimService = new ClaimService();
