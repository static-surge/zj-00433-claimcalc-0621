"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const types_1 = require("../src/types");
const DataRepository_1 = require("../src/repository/DataRepository");
const ClaimService_1 = require("../src/services/ClaimService");
const QueryService_1 = require("../src/services/QueryService");
const SimulationService_1 = require("../src/services/SimulationService");
function setupTestData() {
    const diseases = [
        { id: "D001", name: "高血压", code: "I10", category: "心血管系统" },
        { id: "D002", name: "糖尿病", code: "E11", category: "内分泌代谢" },
        { id: "D003", name: "支气管哮喘", code: "J45", category: "呼吸系统" },
    ];
    diseases.forEach((d) => DataRepository_1.repository.addDisease(d));
    const institutions = [
        {
            id: "H001",
            name: "市第一人民医院",
            code: "HOSP001",
            type: types_1.ChannelType.HOSPITAL,
            level: "三级甲等",
            isDesignated: true,
        },
        {
            id: "P001",
            name: "同仁堂大药房",
            code: "PHARM001",
            type: types_1.ChannelType.PHARMACY,
            level: "连锁",
            isDesignated: true,
        },
        {
            id: "P002",
            name: "非定点药店",
            code: "PHARM002",
            type: types_1.ChannelType.PHARMACY,
            level: "单体",
            isDesignated: false,
        },
    ];
    institutions.forEach((i) => DataRepository_1.repository.addInstitution(i));
    const medicines = [
        {
            id: "M001",
            name: "硝苯地平缓释片",
            code: "YP001",
            specification: "20mg*30片",
            unit: "盒",
            price: 30,
            isSinglePayment: false,
            effectiveDate: "2024-01-01",
            expiryDate: "2026-12-31",
            applicableDiseases: ["D001"],
            allowedInstitutions: ["H001", "P001"],
            reimbursementRatio: 0,
        },
        {
            id: "M002",
            name: "盐酸二甲双胍片",
            code: "YP002",
            specification: "0.5g*60片",
            unit: "盒",
            price: 20,
            isSinglePayment: false,
            effectiveDate: "2024-01-01",
            expiryDate: "2026-12-31",
            applicableDiseases: ["D002"],
            allowedInstitutions: ["H001", "P001"],
            reimbursementRatio: 0,
        },
        {
            id: "M003",
            name: "沙库巴曲缬沙坦钠片",
            code: "YP003",
            specification: "100mg*14片",
            unit: "盒",
            price: 200,
            isSinglePayment: true,
            effectiveDate: "2024-01-01",
            expiryDate: "2026-12-31",
            applicableDiseases: ["D001"],
            allowedInstitutions: ["H001"],
            reimbursementRatio: 0.6,
        },
    ];
    medicines.forEach((m) => DataRepository_1.repository.addMedicine(m));
}
function createResidentPerson(id, name, diseaseIds) {
    return {
        id,
        name,
        idCard: "test-" + id,
        insuranceType: types_1.InsuranceType.RESIDENT,
        annualReimbursedAmount: 0,
        annualDeductiblePaid: 0,
        annualLimit: 2000,
        deductible: 300,
        reimbursementRatio: 0.5,
        diseaseRecords: diseaseIds.map((did) => ({
            diseaseId: did,
            diseaseName: did,
            registeredAt: "2024-01-01",
            isActive: true,
        })),
    };
}
describe("ClaimCalculationEngine", () => {
    beforeEach(() => {
        setupTestData();
    });
    afterEach(() => {
        DataRepository_1.repository.insuredPersons.clear();
        DataRepository_1.repository.medicineCatalogs.clear();
        DataRepository_1.repository.institutions.clear();
        DataRepository_1.repository.purchaseRecords.clear();
        DataRepository_1.repository.diseases.clear();
    });
    test("起付线内全部自付", () => {
        const person = createResidentPerson("P001", "测试人", ["D001"]);
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P001", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        expect(result.isSuccess).toBe(true);
        expect(result.totalAmount).toBe(150);
        expect(result.deductibleAmount).toBe(150);
        expect(result.deductibleRemaining).toBe(150);
        expect(result.reimbursableAmount).toBe(0);
        expect(result.selfPayAmount).toBe(150);
    });
    test("超过起付线部分按比例报销（居民50%）", () => {
        const person = createResidentPerson("P002", "测试人2", ["D001"]);
        DataRepository_1.repository.addInsuredPerson(person);
        const items1 = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        ClaimService_1.claimService.registerPurchase("P002", "H001", "D001", items1, "2025-06-01", types_1.ChannelType.HOSPITAL);
        const items2 = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P002", "H001", "D001", items2, "2025-06-15", types_1.ChannelType.HOSPITAL);
        expect(result.isSuccess).toBe(true);
        expect(result.deductibleAmount).toBe(0);
        expect(result.deductibleRemaining).toBe(300);
        expect(result.reimbursableAmount).toBe(150);
        expect(result.selfPayAmount).toBe(150);
    });
    test("未备案病种全部自费", () => {
        const person = createResidentPerson("P003", "测试人3", []);
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P003", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        expect(result.isSuccess).toBe(true);
        expect(result.reimbursableAmount).toBe(0);
        expect(result.selfPayAmount).toBe(150);
        expect(result.nonReimbursableReasons).toContain("病种未备案");
    });
    test("非定点机构全部自费", () => {
        const person = createResidentPerson("P004", "测试人4", ["D001"]);
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P004", "P002", "D001", items, "2025-06-01", types_1.ChannelType.PHARMACY);
        expect(result.isSuccess).toBe(true);
        expect(result.reimbursableAmount).toBe(0);
        expect(result.selfPayAmount).toBe(150);
        expect(result.nonReimbursableReasons).toContain("非定点医疗机构");
    });
    test("药品不适用病种不予报销", () => {
        const person = createResidentPerson("P005", "测试人5", ["D001", "D002"]);
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
            {
                medicineId: "M002",
                medicineName: "盐酸二甲双胍片",
                quantity: 5,
                unitPrice: 20,
                totalAmount: 100,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P005", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        expect(result.isSuccess).toBe(true);
        expect(result.details[0].reimbursableAmount).toBe(150);
        expect(result.details[1].reimbursableAmount).toBe(0);
        expect(result.details[1].nonReimbursableReasons).toContain("药品不适用该病种");
    });
    test("单独支付药品按单独比例报销", () => {
        const person = createResidentPerson("P006", "测试人6", ["D001"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M003",
                medicineName: "沙库巴曲缬沙坦钠片",
                quantity: 5,
                unitPrice: 200,
                totalAmount: 1000,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P006", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        expect(result.isSuccess).toBe(true);
        expect(result.details[0].isSinglePayment).toBe(true);
        expect(result.details[0].reimbursementRatio).toBe(0.6);
        expect(result.reimbursableAmount).toBe(600);
    });
    test("退费后金额回滚", () => {
        const person = createResidentPerson("P007", "测试人7", ["D001"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P007", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        expect(result.reimbursableAmount).toBe(150);
        const personAfter = DataRepository_1.repository.getInsuredPerson("P007");
        expect(personAfter?.annualReimbursedAmount).toBe(150);
        const refundResult = ClaimService_1.claimService.refund(result.recordId);
        expect(refundResult).not.toBeNull();
        expect(refundResult?.reimbursableAmount).toBe(-150);
        const personAfterRefund = DataRepository_1.repository.getInsuredPerson("P007");
        expect(personAfterRefund?.annualReimbursedAmount).toBe(0);
    });
    test("年度限额限制", () => {
        const person = createResidentPerson("P008", "测试人8", ["D001"]);
        person.annualDeductiblePaid = 300;
        person.annualReimbursedAmount = 1900;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P008", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        expect(result.isSuccess).toBe(true);
        expect(result.annualReimbursedAfter).toBe(2000);
        expect(result.annualLimitRemaining).toBe(0);
        expect(result.nonReimbursableReasons).toContain("超出年度限额");
    });
    test("年度汇总统计正确", () => {
        const person = createResidentPerson("P009", "测试人9", ["D001"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        ClaimService_1.claimService.registerPurchase("P009", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        ClaimService_1.claimService.registerPurchase("P009", "H001", "D001", items, "2025-06-15", types_1.ChannelType.HOSPITAL);
        const summary = QueryService_1.queryService.getAnnualSummary("P009");
        expect(summary.totalAmount).toBe(600);
        expect(summary.reimbursableAmount).toBe(300);
        expect(summary.recordCount).toBe(2);
    });
    test("按病种汇总统计正确", () => {
        const person = createResidentPerson("P010", "测试人10", ["D001", "D002"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items1 = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        ClaimService_1.claimService.registerPurchase("P010", "H001", "D001", items1, "2025-06-01", types_1.ChannelType.HOSPITAL);
        const items2 = [
            {
                medicineId: "M002",
                medicineName: "盐酸二甲双胍片",
                quantity: 5,
                unitPrice: 20,
                totalAmount: 100,
            },
        ];
        ClaimService_1.claimService.registerPurchase("P010", "H001", "D002", items2, "2025-06-02", types_1.ChannelType.HOSPITAL);
        const summary = QueryService_1.queryService.getDiseaseSummary("P010");
        expect(summary.length).toBe(2);
        const d001 = summary.find((d) => d.diseaseId === "D001");
        const d002 = summary.find((d) => d.diseaseId === "D002");
        expect(d001?.totalAmount).toBe(150);
        expect(d001?.reimbursableAmount).toBe(75);
        expect(d002?.totalAmount).toBe(100);
        expect(d002?.reimbursableAmount).toBe(50);
    });
    test("退费后统计不计入", () => {
        const person = createResidentPerson("P011", "测试人11", ["D001"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P011", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        const summaryBefore = QueryService_1.queryService.getAnnualSummary("P011");
        expect(summaryBefore.recordCount).toBe(1);
        expect(summaryBefore.reimbursableAmount).toBe(150);
        ClaimService_1.claimService.refund(result.recordId);
        const summaryAfter = QueryService_1.queryService.getAnnualSummary("P011");
        expect(summaryAfter.recordCount).toBe(0);
        expect(summaryAfter.reimbursableAmount).toBe(0);
    });
    test("报销轨迹包含所有记录", () => {
        const person = createResidentPerson("P012", "测试人12", ["D001"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        const result = ClaimService_1.claimService.registerPurchase("P012", "H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL);
        ClaimService_1.claimService.refund(result.recordId);
        const trajectory = QueryService_1.queryService.getReimbursementTrajectory("P012");
        expect(trajectory.length).toBe(2);
    });
});
describe("AnnualSimulation", () => {
    beforeEach(() => {
        setupTestData();
    });
    afterEach(() => {
        DataRepository_1.repository.insuredPersons.clear();
        DataRepository_1.repository.medicineCatalogs.clear();
        DataRepository_1.repository.institutions.clear();
        DataRepository_1.repository.purchaseRecords.clear();
        DataRepository_1.repository.diseases.clear();
    });
    test("单步购药模拟 - 起付线内", () => {
        const person = createResidentPerson("S001", "模拟人1", ["D001"]);
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S001", "单步起付线测试", [
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items, "2025-01-15", types_1.ChannelType.HOSPITAL),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        expect(result.totalSteps).toBe(1);
        expect(result.successSteps).toBe(1);
        expect(result.steps[0].calculationResult).not.toBeNull();
        expect(result.steps[0].calculationResult?.totalAmount).toBe(150);
        expect(result.steps[0].stateBefore.annualDeductiblePaid).toBe(0);
        expect(result.steps[0].stateAfter.annualDeductiblePaid).toBe(150);
        expect(result.steps[0].deltaDeductible).toBe(150);
        expect(result.finalState.annualReimbursedAmount).toBe(0);
        expect(result.annualSummary.recordCount).toBe(1);
    });
    test("多步购药模拟 - 逐步跨过起付线", () => {
        const person = createResidentPerson("S002", "模拟人2", ["D001"]);
        DataRepository_1.repository.addInsuredPerson(person);
        const items1 = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const items2 = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S002", "多步跨过起付线", [
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items1, "2025-01-15", types_1.ChannelType.HOSPITAL),
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items2, "2025-02-15", types_1.ChannelType.HOSPITAL),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        expect(result.totalSteps).toBe(2);
        expect(result.successSteps).toBe(2);
        const step1 = result.steps[0];
        expect(step1.stateBefore.annualDeductiblePaid).toBe(0);
        expect(step1.stateAfter.annualDeductiblePaid).toBe(300);
        expect(step1.calculationResult?.reimbursableAmount).toBe(0);
        const step2 = result.steps[1];
        expect(step2.stateBefore.annualDeductiblePaid).toBe(300);
        expect(step2.calculationResult?.deductibleAmount).toBe(0);
        expect(step2.calculationResult?.reimbursableAmount).toBe(150);
        expect(step2.deltaReimbursed).toBe(150);
        expect(result.finalState.annualReimbursedAmount).toBe(150);
        expect(result.annualSummary.totalAmount).toBe(600);
        expect(result.annualSummary.reimbursableAmount).toBe(150);
    });
    test("模拟 - 单独支付药品不扣起付线", () => {
        const person = createResidentPerson("S003", "模拟人3", ["D001"]);
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M003",
                medicineName: "沙库巴曲缬沙坦钠片",
                quantity: 5,
                unitPrice: 200,
                totalAmount: 1000,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S003", "单独支付模拟", [
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items, "2025-01-15", types_1.ChannelType.HOSPITAL),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        expect(result.successSteps).toBe(1);
        const step = result.steps[0];
        expect(step.calculationResult?.deductibleAmount).toBe(0);
        expect(step.calculationResult?.reimbursableAmount).toBe(600);
        expect(step.stateAfter.annualDeductiblePaid).toBe(0);
        expect(step.notes.some((n) => n.includes("单独支付"))).toBe(true);
    });
    test("模拟 - 触发年度限额", () => {
        const person = createResidentPerson("S004", "模拟人4", ["D001"]);
        person.annualDeductiblePaid = 300;
        person.annualReimbursedAmount = 1900;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S004", "年度限额模拟", [
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        const step = result.steps[0];
        expect(step.calculationResult?.annualLimitRemaining).toBe(0);
        expect(step.calculationResult?.annualReimbursedAfter).toBe(2000);
        expect(step.notes.some((n) => n.includes("年度限额"))).toBe(true);
    });
    test("模拟 - 购药后再退费", () => {
        const person = createResidentPerson("S005", "模拟人5", ["D001"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S005", "购药退费模拟", [
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL),
            SimulationService_1.simulationService.createRefundAction(0, "2025-06-05"),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        expect(result.totalSteps).toBe(2);
        expect(result.successSteps).toBe(2);
        const step1 = result.steps[0];
        expect(step1.calculationResult?.reimbursableAmount).toBe(150);
        expect(step1.stateAfter.annualReimbursedAmount).toBe(150);
        const step2 = result.steps[1];
        expect(step2.action.type).toBe(types_1.SimulationPlanActionType.REFUND);
        expect(step2.calculationResult?.reimbursableAmount).toBe(-150);
        expect(step2.stateAfter.annualReimbursedAmount).toBe(0);
        expect(step2.deltaReimbursed).toBe(-150);
        expect(result.finalState.annualReimbursedAmount).toBe(0);
        expect(result.annualSummary.recordCount).toBe(0);
        expect(result.trajectory.length).toBe(2);
    });
    test("模拟 - 按病种汇总统计", () => {
        const person = createResidentPerson("S006", "模拟人6", ["D001", "D002"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items1 = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        const items2 = [
            {
                medicineId: "M002",
                medicineName: "盐酸二甲双胍片",
                quantity: 5,
                unitPrice: 20,
                totalAmount: 100,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S006", "病种汇总模拟", [
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items1, "2025-01-15", types_1.ChannelType.HOSPITAL),
            SimulationService_1.simulationService.createPurchaseAction("H001", "D002", items2, "2025-02-15", types_1.ChannelType.HOSPITAL),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        expect(result.diseaseSummary.length).toBe(2);
        const d001 = result.diseaseSummary.find((d) => d.diseaseId === "D001");
        const d002 = result.diseaseSummary.find((d) => d.diseaseId === "D002");
        expect(d001?.totalAmount).toBe(150);
        expect(d001?.reimbursableAmount).toBe(75);
        expect(d002?.totalAmount).toBe(100);
        expect(d002?.reimbursableAmount).toBe(50);
    });
    test("模拟 - 按药品和机构汇总", () => {
        const person = createResidentPerson("S007", "模拟人7", ["D001"]);
        person.annualDeductiblePaid = 300;
        DataRepository_1.repository.addInsuredPerson(person);
        const items1 = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const items2 = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S007", "药品机构汇总", [
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items1, "2025-01-15", types_1.ChannelType.HOSPITAL),
            SimulationService_1.simulationService.createPurchaseAction("P001", "D001", items2, "2025-02-15", types_1.ChannelType.PHARMACY),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        expect(result.medicineSummary.length).toBe(1);
        expect(result.medicineSummary[0].totalQuantity).toBe(15);
        expect(result.medicineSummary[0].totalAmount).toBe(450);
        expect(result.institutionSummary.length).toBe(2);
        const h001 = result.institutionSummary.find((i) => i.institutionId === "H001");
        const p001 = result.institutionSummary.find((i) => i.institutionId === "P001");
        expect(h001?.recordCount).toBe(1);
        expect(h001?.totalAmount).toBe(300);
        expect(p001?.recordCount).toBe(1);
        expect(p001?.totalAmount).toBe(150);
    });
    test("模拟 - 非定点机构全自费", () => {
        const person = createResidentPerson("S008", "模拟人8", ["D001"]);
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 5,
                unitPrice: 30,
                totalAmount: 150,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S008", "非定点模拟", [
            SimulationService_1.simulationService.createPurchaseAction("P002", "D001", items, "2025-01-15", types_1.ChannelType.PHARMACY),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        expect(result.successSteps).toBe(1);
        const step = result.steps[0];
        expect(step.calculationResult?.reimbursableAmount).toBe(0);
        expect(step.calculationResult?.selfPayAmount).toBe(150);
        expect(step.stateAfter.annualDeductiblePaid).toBe(0);
    });
    test("模拟 - 退费后年度限额恢复", () => {
        const person = createResidentPerson("S009", "模拟人9", ["D001"]);
        person.annualDeductiblePaid = 300;
        person.annualReimbursedAmount = 1900;
        DataRepository_1.repository.addInsuredPerson(person);
        const items = [
            {
                medicineId: "M001",
                medicineName: "硝苯地平缓释片",
                quantity: 10,
                unitPrice: 30,
                totalAmount: 300,
            },
        ];
        const plan = SimulationService_1.simulationService.buildPlan("S009", "限额恢复模拟", [
            SimulationService_1.simulationService.createPurchaseAction("H001", "D001", items, "2025-06-01", types_1.ChannelType.HOSPITAL),
            SimulationService_1.simulationService.createRefundAction(0, "2025-06-10"),
        ]);
        const result = SimulationService_1.simulationService.runSimulation(plan);
        expect(result.steps[0].stateAfter.annualLimitRemaining).toBe(0);
        expect(result.steps[1].stateAfter.annualLimitRemaining).toBeGreaterThan(0);
        expect(result.steps[1].notes.some((n) => n.includes("恢复可用"))).toBe(true);
    });
});
//# sourceMappingURL=claim.test.js.map