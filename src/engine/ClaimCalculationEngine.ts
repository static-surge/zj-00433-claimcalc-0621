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
    let deductibleRemaining = annualDeductiblePaid;
    let normalFinalReimbursable = 0;
    let normalSelfPayAfterDeductible = 0;

    if (normalReimbursable > 0) {
      const deductibleToPay = Math.max(
        0,
        person.deductible - annualDeductiblePaid,
      );
      if (deductibleToPay > 0) {
        deductibleAmount = Math.min(deductibleToPay, normalReimbursable);
        deductibleRemaining = annualDeductiblePaid + deductibleAmount;
        const remainingAfterDeductible = normalReimbursable - deductibleAmount;
        normalFinalReimbursable =
          remainingAfterDeductible * person.reimbursementRatio;
        normalSelfPayAfterDeductible =
          deductibleAmount +
          remainingAfterDeductible * (1 - person.reimbursementRatio);
      } else {
        deductibleAmount = 0;
        deductibleRemaining = annualDeductiblePaid;
        normalFinalReimbursable =
          normalReimbursable * person.reimbursementRatio;
        normalSelfPayAfterDeductible =
          normalReimbursable * (1 - person.reimbursementRatio);
      }
    }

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
    deductibleRemaining = Math.round(deductibleRemaining * 100) / 100;

    const result: CalculationResult = {
      recordId,
      insuredPersonId,
      insuredPersonName: person.name,
      purchaseDate,
      institutionName: institution.name,
      diseaseName: disease.name,
      totalAmount: Math.round(totalAmount * 100) / 100,
      deductibleAmount: Math.round(deductibleAmount * 100) / 100,
      deductibleRemaining,
      reimbursableAmount: finalReimbursable,
      selfPayAmount: finalSelfPay,
      nonReimbursableAmount:
        totalNonReimbursable +
        Math.max(0, annualReimbursedAfterRaw - person.annualLimit),
      annualLimitRemaining,
      annualReimbursedAfter,
      details,
      nonReimbursableReasons: globalNonReimbursableReasons,
      isSuccess: true,
    };

    return {
      result,
      stateAfter: {
        annualDeductiblePaid: deductibleRemaining,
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
