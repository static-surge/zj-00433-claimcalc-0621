import {
  PurchaseRecord,
  PurchaseItem,
  CalculationResult,
  RecordStatus,
  ChannelType,
  CalculationStateSnapshot,
} from "../types";
import { repository } from "../repository/DataRepository";
import { claimEngine } from "../engine/ClaimCalculationEngine";

export class ClaimService {
  private repository = repository;
  private engine = claimEngine;
  private personInitialStates = new Map<string, CalculationStateSnapshot>();

  private ensureInitialState(insuredPersonId: string): void {
    if (this.personInitialStates.has(insuredPersonId)) return;
    const person = this.repository.getInsuredPerson(insuredPersonId);
    if (!person) return;
    this.personInitialStates.set(insuredPersonId, {
      annualDeductiblePaid: Math.round(person.annualDeductiblePaid * 100) / 100,
      annualReimbursedAmount:
        Math.round(person.annualReimbursedAmount * 100) / 100,
      annualLimitRemaining:
        Math.round((person.annualLimit - person.annualReimbursedAmount) * 100) /
        100,
    });
  }

  registerPurchase(
    insuredPersonId: string,
    institutionId: string,
    diseaseId: string,
    items: PurchaseItem[],
    purchaseDate: string,
    channelType: ChannelType,
  ): CalculationResult {
    this.ensureInitialState(insuredPersonId);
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

    const insuredPersonId = originalRecord.insuredPersonId;
    this.ensureInitialState(insuredPersonId);
    const person = this.repository.getInsuredPerson(insuredPersonId);
    if (!person) {
      return null;
    }

    const originalResult = originalRecord.calculationResult;
    if (!originalResult) {
      return null;
    }

    originalRecord.status = RecordStatus.REFUNDED;
    this.repository.addPurchaseRecord(originalRecord);

    this.recalculateAllNormalRecords(insuredPersonId);

    const updatedPerson = this.repository.getInsuredPerson(insuredPersonId)!;

    const refundItems: PurchaseItem[] = originalRecord.items.map((item) => ({
      ...item,
      quantity: -item.quantity,
      totalAmount: -item.totalAmount,
    }));

    const refundDetails = originalResult.details.map((d) => ({
      ...d,
      totalAmount: Math.round(-d.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(-d.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(-d.selfPayAmount * 100) / 100,
      nonReimbursableAmount: Math.round(-d.nonReimbursableAmount * 100) / 100,
    }));

    const refundRecordId = this.generateRecordId();
    const refundDeductibleRemaining = Math.max(
      0,
      Math.round(
        (updatedPerson.deductible - updatedPerson.annualDeductiblePaid) * 100,
      ) / 100,
    );
    const refundResult: CalculationResult = {
      ...originalResult,
      recordId: refundRecordId,
      totalAmount: Math.round(-originalResult.totalAmount * 100) / 100,
      deductibleAmount:
        Math.round(-originalResult.deductibleAmount * 100) / 100,
      annualDeductiblePaid: updatedPerson.annualDeductiblePaid,
      deductibleRemaining: refundDeductibleRemaining,
      reimbursableAmount:
        Math.round(-originalResult.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(-originalResult.selfPayAmount * 100) / 100,
      nonReimbursableAmount:
        Math.round(-originalResult.nonReimbursableAmount * 100) / 100,
      annualReimbursedAfter: updatedPerson.annualReimbursedAmount,
      annualLimitRemaining:
        updatedPerson.annualLimit - updatedPerson.annualReimbursedAmount,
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
      totalAmount: Math.round(-originalRecord.totalAmount * 100) / 100,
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

    const insuredPersonId = originalRecord.insuredPersonId;
    this.ensureInitialState(insuredPersonId);
    const person = this.repository.getInsuredPerson(insuredPersonId);
    if (!person) {
      return null;
    }

    const originalResult = originalRecord.calculationResult;
    if (!originalResult) {
      return null;
    }

    originalRecord.status = RecordStatus.REVERSED;
    this.repository.addPurchaseRecord(originalRecord);

    this.recalculateAllNormalRecords(insuredPersonId);

    const updatedPerson = this.repository.getInsuredPerson(insuredPersonId)!;

    const reverseDetails = originalResult.details.map((d) => ({
      ...d,
      totalAmount: Math.round(-d.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(-d.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(-d.selfPayAmount * 100) / 100,
      nonReimbursableAmount: Math.round(-d.nonReimbursableAmount * 100) / 100,
    }));

    const reverseDeductibleRemaining = Math.max(
      0,
      Math.round(
        (updatedPerson.deductible - updatedPerson.annualDeductiblePaid) * 100,
      ) / 100,
    );

    return {
      ...originalResult,
      totalAmount: Math.round(-originalResult.totalAmount * 100) / 100,
      deductibleAmount:
        Math.round(-originalResult.deductibleAmount * 100) / 100,
      annualDeductiblePaid: updatedPerson.annualDeductiblePaid,
      deductibleRemaining: reverseDeductibleRemaining,
      reimbursableAmount:
        Math.round(-originalResult.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(-originalResult.selfPayAmount * 100) / 100,
      nonReimbursableAmount:
        Math.round(-originalResult.nonReimbursableAmount * 100) / 100,
      annualReimbursedAfter: updatedPerson.annualReimbursedAmount,
      annualLimitRemaining:
        updatedPerson.annualLimit - updatedPerson.annualReimbursedAmount,
      details: reverseDetails,
      nonReimbursableReasons: ["红冲撤销"],
    };
  }

  private recalculateAllNormalRecords(insuredPersonId: string): void {
    const person = this.repository.getInsuredPerson(insuredPersonId);
    if (!person) return;

    this.ensureInitialState(insuredPersonId);
    const initState = this.personInitialStates.get(insuredPersonId)!;

    const allRecords =
      this.repository.getPurchaseRecordsByInsuredPerson(insuredPersonId);
    const normalRecords = allRecords.filter(
      (r) => r.status === RecordStatus.NORMAL,
    );

    let rollingState: CalculationStateSnapshot = {
      annualDeductiblePaid: initState.annualDeductiblePaid,
      annualReimbursedAmount: initState.annualReimbursedAmount,
      annualLimitRemaining:
        person.annualLimit - initState.annualReimbursedAmount,
    };

    for (const record of normalRecords) {
      const { result, stateAfter } = this.engine.calculateWithState(
        record.id,
        insuredPersonId,
        record.institutionId,
        record.diseaseId,
        record.items,
        record.purchaseDate,
        rollingState,
      );

      record.calculationResult = result;
      this.repository.addPurchaseRecord(record);

      rollingState = stateAfter;
    }

    person.annualDeductiblePaid = rollingState.annualDeductiblePaid;
    person.annualReimbursedAmount = rollingState.annualReimbursedAmount;
    this.repository.updateInsuredPerson(person);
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
