import mongoose, { Schema } from "mongoose";
import type { IDeploymentService } from "../types/domain.js";

const deploymentServiceSchema = new Schema<IDeploymentService>(
  {
    name: {
      type: String,
      required: [true, "Service name is required"],
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    slug: {
      type: String,
      required: [true, "Service slug is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase kebab-case"],
    },
    description: {
      type: String,
      required: [true, "Description is required"],
      trim: true,
      maxlength: 1000,
    },
    environment: {
      type: String,
      enum: ["development", "staging", "production"],
      default: "staging",
      index: true,
    },
    version: {
      type: String,
      required: [true, "Semantic version is required"],
      trim: true,
      match: [/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/, "Version must follow SemVer (e.g. 1.0.0)"],
    },
    status: {
      type: String,
      enum: ["healthy", "degraded", "deploying", "stopped", "failed"],
      default: "healthy",
      index: true,
    },
    repositoryUrl: {
      type: String,
      trim: true,
    },
    endpointUrl: {
      type: String,
      trim: true,
    },
    ownerTeam: {
      type: String,
      required: [true, "Owner team is required"],
      trim: true,
      maxlength: 80,
    },
    replicas: {
      type: Number,
      default: 1,
      min: 0,
      max: 100,
    },
    tags: {
      type: [String],
      default: [],
    },
    lastDeployedAt: {
      type: Date,
      default: () => new Date(),
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

deploymentServiceSchema.index({ name: "text", description: "text", ownerTeam: "text" });
deploymentServiceSchema.index({ environment: 1, status: 1 });

export const DeploymentService = mongoose.model<IDeploymentService>(
  "DeploymentService",
  deploymentServiceSchema
);
