import {
  InsuredPerson,
  MedicineCatalog,
  MedicalInstitution,
  PurchaseRecord,
  Disease,
  RecordStatus,
} from "../types";

export class DataRepository {
  private insuredPersons: Map<string, InsuredPerson> = new Map();
  private medicineCatalogs: Map<string, MedicineCatalog> = new Map();
  private institutions: Map<string, MedicalInstitution> = new Map();
  private purchaseRecords: Map<string, PurchaseRecord> = new Map();
  private diseases: Map<string, Disease> = new Map();

  addInsuredPerson(person: InsuredPerson): void {
    this.insuredPersons.set(person.id, person);
  }

  getInsuredPerson(id: string): InsuredPerson | undefined {
    return this.insuredPersons.get(id);
  }

  updateInsuredPerson(person: InsuredPerson): void {
    this.insuredPersons.set(person.id, person);
  }

  addMedicine(medicine: MedicineCatalog): void {
    this.medicineCatalogs.set(medicine.id, medicine);
  }

  getMedicine(id: string): MedicineCatalog | undefined {
    return this.medicineCatalogs.get(id);
  }

  getMedicineByCode(code: string): MedicineCatalog | undefined {
    for (const medicine of this.medicineCatalogs.values()) {
      if (medicine.code === code) return medicine;
    }
    return undefined;
  }

  addInstitution(institution: MedicalInstitution): void {
    this.institutions.set(institution.id, institution);
  }

  getInstitution(id: string): MedicalInstitution | undefined {
    return this.institutions.get(id);
  }

  addDisease(disease: Disease): void {
    this.diseases.set(disease.id, disease);
  }

  getDisease(id: string): Disease | undefined {
    return this.diseases.get(id);
  }

  addPurchaseRecord(record: PurchaseRecord): void {
    this.purchaseRecords.set(record.id, record);
  }

  getPurchaseRecord(id: string): PurchaseRecord | undefined {
    return this.purchaseRecords.get(id);
  }

  getPurchaseRecordsByInsuredPerson(insuredPersonId: string): PurchaseRecord[] {
    const records: PurchaseRecord[] = [];
    for (const record of this.purchaseRecords.values()) {
      if (record.insuredPersonId === insuredPersonId) {
        records.push(record);
      }
    }
    return records.sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate));
  }

  getActiveRecordsByInsuredPerson(insuredPersonId: string): PurchaseRecord[] {
    return this.getPurchaseRecordsByInsuredPerson(insuredPersonId).filter(
      (r) => r.status === RecordStatus.NORMAL,
    );
  }

  getAllInsuredPersons(): InsuredPerson[] {
    return Array.from(this.insuredPersons.values());
  }

  getAllMedicines(): MedicineCatalog[] {
    return Array.from(this.medicineCatalogs.values());
  }

  getAllInstitutions(): MedicalInstitution[] {
    return Array.from(this.institutions.values());
  }

  getAllDiseases(): Disease[] {
    return Array.from(this.diseases.values());
  }

  getAllPurchaseRecords(): PurchaseRecord[] {
    return Array.from(this.purchaseRecords.values());
  }
}

export const repository = new DataRepository();
