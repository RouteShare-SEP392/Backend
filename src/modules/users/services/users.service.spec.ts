jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {
    constructor(private readonly config: Record<string, unknown> = {}) {}
    get(key: string, fallback?: unknown) {
      return this.config[key] ?? fallback;
    }
  },
}));
import { ConfigService } from "@nestjs/config";
import { StorageService } from "../../../core/storage/storage.service";
import { UsersService } from "./users.service";

describe("UsersService profile updates", () => {
  const storage = new StorageService(
    new ConfigService({
      AZURE_STORAGE_CONNECTION_STRING: `DefaultEndpointsProtocol=https;AccountName=profiletest;AccountKey=${Buffer.alloc(32, 1).toString("base64")};EndpointSuffix=core.windows.net`,
      AZURE_STORAGE_CONTAINER_NAME: "media",
    }),
  );
  let repo: any;
  let service: UsersService;
  beforeEach(() => {
    repo = {
      findOne: jest.fn().mockResolvedValue({ id: "owner" }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    service = new UsersService(repo, {} as any, storage);
  });
  it("trims names and only updates supplied fields", async () => {
    await service.updateProfile("owner", {
      fullName: "  Nguyễn An  ",
      dateOfBirth: "2000-02-29",
    });
    expect(repo.update).toHaveBeenCalledWith("owner", {
      fullName: "Nguyễn An",
      dateOfBirth: "2000-02-29",
    });
  });
  it("clears nullable fields and leaves omitted values untouched", async () => {
    await service.updateProfile("owner", {
      bio: null,
      avatarUrl: null,
      dateOfBirth: null,
      gender: null,
    });
    expect(repo.update).toHaveBeenCalledWith("owner", {
      bio: null,
      avatarUrl: null,
      dateOfBirth: null,
      gender: null,
    });
  });
  it.each([
    { fullName: null },
    { fullName: "   " },
    { fullName: "A" },
    { dateOfBirth: "abc" },
    { dateOfBirth: "2001-02-29" },
    { dateOfBirth: "2000-01-01T00:00:00Z" },
    { dateOfBirth: "2999-01-01" },
    { role: "ADMIN" },
    { isPhoneVerified: true },
    { avatarUrl: "uploads/other/avatar/a.jpg" },
    { avatarUrl: "uploads/owner/identity_card/a.jpg" },
  ])("rejects invalid or privileged updates %j", async (input) => {
    await expect(
      service.updateProfile("owner", input as any),
    ).rejects.toThrow();
    expect(repo.update).not.toHaveBeenCalled();
  });
  it("stores the owned key instead of a legacy Azure URL or SAS", async () => {
    await service.updateProfile("owner", {
      avatarUrl:
        "https://profiletest.blob.core.windows.net/media/uploads/owner/avatar/photo.jpg?sv=old&sig=old",
    });
    expect(repo.update).toHaveBeenCalledWith("owner", {
      avatarUrl: "uploads/owner/avatar/photo.jpg",
    });
  });
  it("verified phone uses a dedicated internal update", async () => {
    await service.updateVerifiedPhone("owner", "0912345678");
    expect(repo.update).toHaveBeenCalledWith("owner", {
      phone: "0912345678",
      isPhoneVerified: true,
    });
  });
});
