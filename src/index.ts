import { loadSampleData } from "./data/sampleData";
import { claimService } from "./services/ClaimService";
import { queryService } from "./services/QueryService";
import { repository } from "./repository/DataRepository";
import { PurchaseItem, ChannelType } from "./types";

function printResult(title: string, result: any): void {
  console.log("\n" + "=".repeat(60));
  console.log(title);
  console.log("=".repeat(60));
  console.log(JSON.stringify(result, null, 2));
}

function main(): void {
  loadSampleData();
  console.log("门诊慢性病用药待遇核算系统 - 示例演示");
  console.log("========================================");

  console.log("\n【参保人员】");
  repository.getAllInsuredPersons().forEach((p) => {
    console.log(
      `  ${p.id}: ${p.name} (${p.insuranceType === "resident" ? "居民" : "职工"}) - 备案病种: ${p.diseaseRecords.map((d) => d.diseaseName).join(", ") || "无"}`,
    );
  });

  console.log("\n【药品目录】");
  repository.getAllMedicines().forEach((m) => {
    console.log(
      `  ${m.id}: ${m.name} - ￥${m.price}/${m.unit} - ${m.isSinglePayment ? "单独支付" : "普通"} - 适用: ${m.applicableDiseases.join(",")}`,
    );
  });

  console.log("\n【医疗机构】");
  repository.getAllInstitutions().forEach((i) => {
    console.log(
      `  ${i.id}: ${i.name} (${i.type === "hospital" ? "医院" : "药店"}) - ${i.isDesignated ? "定点" : "非定点"}`,
    );
  });

  const items1: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 2,
      unitPrice: 28.5,
      totalAmount: 57.0,
    },
    {
      medicineId: "M002",
      medicineName: "盐酸二甲双胍片",
      quantity: 3,
      unitPrice: 15.8,
      totalAmount: 47.4,
    },
  ];

  const result1 = claimService.registerPurchase(
    "PAT001",
    "H001",
    "D001",
    items1,
    "2025-06-01",
    ChannelType.HOSPITAL,
  );
  printResult(
    "场景一：张小明（居民医保，已备案高血压糖尿病）- 市一医院购药（首次，起付线内）",
    result1,
  );

  const items2: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 5,
      unitPrice: 28.5,
      totalAmount: 142.5,
    },
    {
      medicineId: "M005",
      medicineName: "复方丹参滴丸",
      quantity: 3,
      unitPrice: 35.6,
      totalAmount: 106.8,
    },
  ];

  const result2 = claimService.registerPurchase(
    "PAT001",
    "P001",
    "D001",
    items2,
    "2025-06-15",
    ChannelType.PHARMACY,
  );
  printResult(
    "场景二：张小明 - 同仁堂药店购药（超起付线，居民50%报销）",
    result2,
  );

  const items3: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 2,
      unitPrice: 28.5,
      totalAmount: 57.0,
    },
    {
      medicineId: "M006",
      medicineName: "维生素C片",
      quantity: 1,
      unitPrice: 8.5,
      totalAmount: 8.5,
    },
  ];

  const result3 = claimService.registerPurchase(
    "PAT001",
    "H001",
    "D003",
    items3,
    "2025-06-20",
    ChannelType.HOSPITAL,
  );
  printResult("场景三：张小明 - 用哮喘病种开药（未备案，全部自费）", result3);

  const items4: PurchaseItem[] = [
    {
      medicineId: "M004",
      medicineName: "布地奈德福莫特罗粉吸入剂",
      quantity: 2,
      unitPrice: 245.0,
      totalAmount: 490.0,
    },
  ];

  const result4 = claimService.registerPurchase(
    "PAT002",
    "H002",
    "D003",
    items4,
    "2025-06-05",
    ChannelType.HOSPITAL,
  );
  printResult(
    "场景四：李小红（职工医保，已备案哮喘）- 社区医院购药（职工70%报销）",
    result4,
  );

  const items5: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 5,
      unitPrice: 28.5,
      totalAmount: 142.5,
    },
  ];

  const result5 = claimService.registerPurchase(
    "PAT003",
    "H001",
    "D001",
    items5,
    "2025-06-10",
    ChannelType.HOSPITAL,
  );
  printResult("场景五：王小刚（居民医保，未备案任何病种）- 全部自费", result5);

  const items6: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 2,
      unitPrice: 28.5,
      totalAmount: 57.0,
    },
  ];

  const result6 = claimService.registerPurchase(
    "PAT001",
    "P002",
    "D001",
    items6,
    "2025-06-25",
    ChannelType.PHARMACY,
  );
  printResult("场景六：张小明 - 非定点药店购药（全部自费）", result6);

  const items7: PurchaseItem[] = [
    {
      medicineId: "M003",
      medicineName: "沙库巴曲缬沙坦钠片",
      quantity: 3,
      unitPrice: 198.0,
      totalAmount: 594.0,
    },
  ];

  const result7 = claimService.registerPurchase(
    "PAT001",
    "H001",
    "D001",
    items7,
    "2025-07-01",
    ChannelType.HOSPITAL,
  );
  printResult(
    "场景七：张小明 - 单独支付药品（沙库巴曲缬沙坦，60%报销）",
    result7,
  );

  const refundResult = claimService.refund(result7.recordId);
  printResult("场景八：退费 - 上述单独支付药品退费冲正", refundResult);

  const trajectory = queryService.getReimbursementTrajectory("PAT001");
  printResult("张小明 - 全年报销轨迹", trajectory);

  const annualSummary = queryService.getAnnualSummary("PAT001");
  printResult("张小明 - 年度汇总", annualSummary);

  const diseaseSummary = queryService.getDiseaseSummary("PAT001");
  printResult("张小明 - 按病种汇总", diseaseSummary);

  const medicineSummary = queryService.getMedicineSummary("PAT001");
  printResult("张小明 - 按药品汇总", medicineSummary);

  const institutionSummary = queryService.getInstitutionSummary("PAT001");
  printResult("张小明 - 按机构汇总", institutionSummary);
}

main();
