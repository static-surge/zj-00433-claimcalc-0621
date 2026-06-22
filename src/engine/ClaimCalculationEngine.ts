import {
  InsuredPerson,
  MedicineCatalog,
  MedicalInstitution,
  PurchaseItem,
  ReimbursementDetail,
  CalculationResult,
  CalculationStateSnapshot,
  InsuranceType,
} from "../types";
import { repository } from "../repository/DataRepository";

interface CalculationResultWithState {
  result: CalculationResult;
  stateAfter: CalculationStateSnapshot;
}

export class ClaimCalculationEngine {
  private repository = repository;

  calculate(
    recordId: string,
    insuredPersonId: string,
    institutionId: string,
    diseaseId: string,
    items: PurchaseItem[],
    purchaseDate: string,
  ): CalculationResult {
    return this.calculateWithState(
      recordId,
      insuredPersonId,
      institutionId,
      diseaseId,
      items,
      purchaseDate,
    ).result;
  }

  calculateWithState(
    recordId: string,
    insuredPersonId: string,
    institutionId: string,
    diseaseId: string,
    items: PurchaseItem[],
    purchaseDate: string,
    overrideState?: CalculationStateSnapshot,
  ): CalculationResultWithState {
    const person = this.repository.getInsuredPerson(insuredPersonId);
    if (!person) {
      const errState: CalculationStateSnapshot = {
        annualDeductiblePaid: overrideState?.annualDeductiblePaid ?? 0,
        annualReimbursedAmount: overrideState?.annualReimbursedAmount ?? 0,
        annualLimitRemaining: overrideState?.annualLimitRemaining ?? 0,
      };
      return {
        result: this.createErrorResult(
          recordId,
          insuredPersonId,
          "参保人不存在",
        ),
        stateAfter: errState,
      };
    }

    const annualDeductiblePaid =
      overrideState?.annualDeductiblePaid ?? person.annualDeductiblePaid;
    const annualReimbursedAmount =
      overrideState?.annualReimbursedAmount ?? person.annualReimbursedAmount;

    const effectivePerson: InsuredPerson = {
      ...person,
      annualDeductiblePaid,
      annualReimbursedAmount,
    };

    const institution = this.repository.getInstitution(institutionId);
    if (!institution) {
      return {
        result: this.createErrorResult(
          recordId,
          insuredPersonId,
          "医疗机构不存在",
        ),
        stateAfter: {
          annualDeductiblePaid,
          annualReimbursedAmount,
          annualLimitRemaining: person.annualLimit - annualReimbursedAmount,
        },
      };
    }

    const disease = this.repository.getDisease(diseaseId);
    if (!disease) {
      return {
        result: this.createErrorResult(recordId, insuredPersonId, "病种不存在"),
        stateAfter: {
          annualDeductiblePaid,
          annualReimbursedAmount,
          annualLimitRemaining: person.annualLimit - annualReimbursedAmount,
        },
      };
    }

    const diseaseRecord = person.diseaseRecords.find(
      (dr) => dr.diseaseId === diseaseId && dr.isActive,
    );
    const diseaseNotRegistered = !diseaseRecord;

    let totalAmount = 0;
    let totalNonReimbursable = 0;
    const details: ReimbursementDetail[] = [];
    const globalNonReimbursableReasons: string[] = [];

    let normalReimbursable = 0;
    let singlePaymentReimbursable = 0;
    let singlePaymentSelfPay = 0;

    if (diseaseNotRegistered) {
      globalNonReimbursableReasons.push("病种未备案");
    }

    if (!institution.isDesignated) {
      globalNonReimbursableReasons.push("非定点医疗机构");
    }

    for (const item of items) {
      const detail = this.calculateItem(
        item,
        effectivePerson,
        institution,
        diseaseId,
        purchaseDate,
        diseaseNotRegistered,
      );
      details.push(detail);
      totalAmount += detail.totalAmount;
      totalNonReimbursable += detail.nonReimbursableAmount;

      if (detail.reimbursableAmount > 0) {
        if (detail.isSinglePayment) {
          singlePaymentReimbursable +=
            detail.reimbursableAmount * detail.reimbursementRatio;
          singlePaymentSelfPay +=
            detail.reimbursableAmount * (1 - detail.reimbursementRatio);
        } else {
          normalReimbursable += detail.reimbursableAmount;
        }
      }
    }

    let deductibleAmount = 0;
    let annualDeductiblePaidAfter = annualDeductiblePaid;
    let normalFinalReimbursable = 0;
    let normalSelfPayAfterDeductible = 0;

    if (normalReimbursable > 0) {
      const deductibleToPay = Math.max(
        0,
        person.deductible - annualDeductiblePaid,
      );
      if (deductibleToPay > 0) {
        deductibleAmount = Math.min(deductibleToPay, normalReimbursable);
        annualDeductiblePaidAfter = annualDeductiblePaid + deductibleAmount;
        const remainingAfterDeductible = normalReimbursable - deductibleAmount;
        normalFinalReimbursable =
          remainingAfterDeductible * person.reimbursementRatio;
        normalSelfPayAfterDeductible =
          deductibleAmount +
          remainingAfterDeductible * (1 - person.reimbursementRatio);
      } else {
        deductibleAmount = 0;
        annualDeductiblePaidAfter = annualDeductiblePaid;
        normalFinalReimbursable =
          normalReimbursable * person.reimbursementRatio;
        normalSelfPayAfterDeductible =
          normalReimbursable * (1 - person.reimbursementRatio);
      }
    }

    const deductibleRemaining = Math.max(
      0,
      Math.round((person.deductible - annualDeductiblePaidAfter) * 100) / 100,
    );

    let finalReimbursable = normalFinalReimbursable + singlePaymentReimbursable;
    let finalSelfPay =
      normalSelfPayAfterDeductible +
      singlePaymentSelfPay +
      totalNonReimbursable;

    finalReimbursable = Math.round(finalReimbursable * 100) / 100;
    finalSelfPay = Math.round(finalSelfPay * 100) / 100;
    totalNonReimbursable = Math.round(totalNonReimbursable * 100) / 100;

    const annualReimbursedAfterRaw =
      Math.round((annualReimbursedAmount + finalReimbursable) * 100) / 100;
    let annualLimitRemainingRaw = Math.max(
      0,
      Math.round((person.annualLimit - annualReimbursedAfterRaw) * 100) / 100,
    );

    if (annualReimbursedAfterRaw > person.annualLimit) {
      const overLimit = annualReimbursedAfterRaw - person.annualLimit;
      finalReimbursable =
        Math.round((finalReimbursable - overLimit) * 100) / 100;
      finalSelfPay = Math.round((finalSelfPay + overLimit) * 100) / 100;
      globalNonReimbursableReasons.push("超出年度限额");
    }

    const annualReimbursedAfter = Math.min(
      annualReimbursedAfterRaw,
      person.annualLimit,
    );
    const annualLimitRemaining = Math.max(
      0,
      Math.round((person.annualLimit - annualReimbursedAfter) * 100) / 100,
    );
    annualDeductiblePaidAfter =
      Math.round(annualDeductiblePaidAfter * 100) / 100;

    const finalReimbursableRawBeforeLimit =
      normalFinalReimbursable + singlePaymentReimbursable;
    const nonReimbursableTotal =
      totalNonReimbursable +
      Math.max(0, annualReimbursedAfterRaw - person.annualLimit);

    const normalDetailIndices: number[] = [];
    const singleDetailIndices: number[] = [];
    let normalDetailReimbBaseTotal = 0;
    let singleDetailReimbBaseTotal = 0;

    for (let idx = 0; idx < details.length; idx++) {
      const d = details[idx];
      if (d.baseReimbursableAmount > 0) {
        if (d.isSinglePayment) {
          singleDetailIndices.push(idx);
          singleDetailReimbBaseTotal +=
            d.baseReimbursableAmount * d.reimbursementRatio;
        } else {
          normalDetailIndices.push(idx);
          normalDetailReimbBaseTotal += d.baseReimbursableAmount;
        }
      }
    }

    let finalSingleReimbursableTotal = 0;
    let finalNormalReimbursableTotal = 0;
    if (finalReimbursableRawBeforeLimit > 0) {
      const singleShare =
        singlePaymentReimbursable / finalReimbursableRawBeforeLimit;
      const normalShare =
        normalFinalReimbursable / finalReimbursableRawBeforeLimit;
      finalSingleReimbursableTotal =
        Math.round(finalReimbursable * singleShare * 100) / 100;
      finalNormalReimbursableTotal =
        Math.round(finalReimbursable * normalShare * 100) / 100;
      const roundDiff =
        Math.round(
          (finalReimbursable -
            finalSingleReimbursableTotal -
            finalNormalReimbursableTotal) *
            100,
        ) / 100;
      finalNormalReimbursableTotal =
        Math.round((finalNormalReimbursableTotal + roundDiff) * 100) / 100;
    }

    let accumSingleReimb = 0;
    for (let i = 0; i < singleDetailIndices.length; i++) {
      const idx = singleDetailIndices[i];
      const d = details[idx];
      const base = d.baseReimbursableAmount * d.reimbursementRatio;
      const weight =
        singleDetailReimbBaseTotal > 0 ? base / singleDetailReimbBaseTotal : 0;
      const allocatedReimb =
        i === singleDetailIndices.length - 1
          ? Math.round(
              (finalSingleReimbursableTotal - accumSingleReimb) * 100,
            ) / 100
          : Math.round(finalSingleReimbursableTotal * weight * 100) / 100;
      const actualReimb = Math.max(0, allocatedReimb);
      d.reimbursableAmount = Math.round(actualReimb * 100) / 100;
      accumSingleReimb =
        Math.round((accumSingleReimb + actualReimb) * 100) / 100;
      d.selfPayAmount =
        Math.round((d.totalAmount - d.reimbursableAmount) * 100) / 100;
    }

    let accumNormalReimb = 0;
    for (let i = 0; i < normalDetailIndices.length; i++) {
      const idx = normalDetailIndices[i];
      const d = details[idx];
      const weight =
        normalDetailReimbBaseTotal > 0
          ? d.baseReimbursableAmount / normalDetailReimbBaseTotal
          : 0;
      const allocatedReimb =
        i === normalDetailIndices.length - 1
          ? Math.round(
              (finalNormalReimbursableTotal - accumNormalReimb) * 100,
            ) / 100
          : Math.round(finalNormalReimbursableTotal * weight * 100) / 100;
      const actualReimb = Math.max(0, allocatedReimb);
      d.reimbursableAmount = Math.round(actualReimb * 100) / 100;
      accumNormalReimb =
        Math.round((accumNormalReimb + actualReimb) * 100) / 100;
      d.selfPayAmount =
        Math.round((d.totalAmount - d.reimbursableAmount) * 100) / 100;
    }

    for (const d of details) {
      d.totalAmount = Math.round(d.totalAmount * 100) / 100;
      d.reimbursableAmount = Math.round(d.reimbursableAmount * 100) / 100;
      d.selfPayAmount = Math.round(d.selfPayAmount * 100) / 100;
      d.nonReimbursableAmount = Math.round(d.nonReimbursableAmount * 100) / 100;
    }

    const result: CalculationResult = {
      recordId,
      insuredPersonId,
      insuredPersonName: person.name,
      purchaseDate,
      institutionName: institution.name,
      diseaseName: disease.name,
      totalAmount: Math.round(totalAmount * 100) / 100,
      deductibleAmount: Math.round(deductibleAmount * 100) / 100,
      annualDeductiblePaid: annualDeductiblePaidAfter,
      deductibleRemaining,
      reimbursableAmount: finalReimbursable,
      selfPayAmount: finalSelfPay,
      nonReimbursableAmount: nonReimbursableTotal,
      annualLimitRemaining,
      annualReimbursedAfter,
      details,
      nonReimbursableReasons: globalNonReimbursableReasons,
      isSuccess: true,
    };

    return {
      result,
      stateAfter: {
        annualDeductiblePaid: annualDeductiblePaidAfter,
        annualReimbursedAmount: annualReimbursedAfter,
        annualLimitRemaining,
      },
    };
  }

  private calculateItem(
    item: PurchaseItem,
    person: InsuredPerson,
    institution: MedicalInstitution,
    diseaseId: string,
    purchaseDate: string,
    diseaseNotRegistered: boolean,
  ): ReimbursementDetail {
    const medicine = this.repository.getMedicine(item.medicineId);
    const nonReimbursableReasons: string[] = [];
    let isEligible = true;
    let reimbursementRatio = 0;
    let isSinglePayment = false;

    if (!medicine) {
      nonReimbursableReasons.push("药品不在目录内");
      isEligible = false;
    } else {
      isSinglePayment = medicine.isSinglePayment;

      if (
        purchaseDate < medicine.effectiveDate ||
        purchaseDate > medicine.expiryDate
      ) {
        nonReimbursableReasons.push("药品不在有效期内");
        isEligible = false;
      }

      if (!medicine.applicableDiseases.includes(diseaseId)) {
        nonReimbursableReasons.push("药品不适用该病种");
        isEligible = false;
      }

      if (!medicine.allowedInstitutions.includes(institution.id)) {
        nonReimbursableReasons.push("该机构不允许销售此药品");
        isEligible = false;
      }

      if (diseaseNotRegistered) {
        isEligible = false;
      }

      if (!institution.isDesignated) {
        isEligible = false;
      }

      if (isEligible) {
        reimbursementRatio =
          medicine.reimbursementRatio > 0
            ? medicine.reimbursementRatio
            : person.reimbursementRatio;
      }
    }

    const totalAmount = item.totalAmount;
    let reimbursableAmount = 0;
    let selfPayAmount = 0;
    let nonReimbursableAmount = 0;

    if (isEligible) {
      reimbursableAmount = totalAmount;
      selfPayAmount = 0;
    } else {
      nonReimbursableAmount = totalAmount;
      selfPayAmount = totalAmount;
    }

    return {
      medicineId: item.medicineId,
      medicineName: medicine?.name || item.medicineName,
      totalAmount: Math.round(totalAmount * 100) / 100,
      baseReimbursableAmount: Math.round(reimbursableAmount * 100) / 100,
      reimbursableAmount: Math.round(reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(selfPayAmount * 100) / 100,
      nonReimbursableAmount: Math.round(nonReimbursableAmount * 100) / 100,
      nonReimbursableReasons,
      isSinglePayment,
      reimbursementRatio,
    };
  }

  private createErrorResult(
    recordId: string,
    insuredPersonId: string,
    errorMessage: string,
  ): CalculationResult {
    return {
      recordId,
      insuredPersonId,
      insuredPersonName: "",
      purchaseDate: "",
      institutionName: "",
      diseaseName: "",
      totalAmount: 0,
      deductibleAmount: 0,
      annualDeductiblePaid: 0,
      deductibleRemaining: 0,
      reimbursableAmount: 0,
      selfPayAmount: 0,
      nonReimbursableAmount: 0,
      annualLimitRemaining: 0,
      annualReimbursedAfter: 0,
      details: [],
      nonReimbursableReasons: [errorMessage],
      isSuccess: false,
    };
  }
}

export const claimEngine = new ClaimCalculationEngine();
