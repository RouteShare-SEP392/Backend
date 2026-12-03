import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from "@nestjs/graphql";
import { Test } from "@nestjs/testing";
import { printSchema } from "graphql";
import { AdminSupportCatalogResolver } from "../admin-support-catalog.resolver";
import { AdminSupportCaseResolver } from "../admin-support-case.resolver";
import { BookingIncidentReportResolver } from "../booking-incident-report.resolver";
import { SupportCaseResolver } from "../support-case.resolver";
import { SupportCatalogResolver } from "../support-catalog.resolver";

it("builds the support schema alongside existing incident-report queries", async () => {
  const module = await Test.createTestingModule({
    imports: [GraphQLSchemaBuilderModule],
  }).compile();
  try {
    const schema = await module
      .get(GraphQLSchemaFactory)
      .create([
        AdminSupportCatalogResolver,
        AdminSupportCaseResolver,
        BookingIncidentReportResolver,
        SupportCaseResolver,
        SupportCatalogResolver,
      ]);
    const sdl = printSchema(schema);
    expect(sdl).toContain("reportEnrollmentIncident(");
    expect(sdl).toContain("postTripSupportCatalog(");
    expect(sdl).toContain("myRecentSupportSubjects(role: String!): [RecentSupportSubject!]!");
    expect(sdl).toContain("publishSupportCaseResult(");
    expect(sdl).toContain("input SaveSupportIssueInput {");
    expect(sdl).toContain("photoKeys: [String!]");
    expect(sdl).toContain("photoUrls: [String!]");
    expect(sdl).toContain("conductGuidance: SupportConductGuidance!");
    expect(schema.getType("SupportCase")?.toString()).toBe("SupportCase");
    expect(sdl.split("type SupportCase {")[1].split("}")[0]).not.toContain(
      "internalNote",
    );
  } finally {
    await module.close();
  }
});
