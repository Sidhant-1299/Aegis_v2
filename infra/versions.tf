terraform {
  required_version = ">= 1.10, < 2.0"
  backend "local" { path = "aegis-private.tfstate" }
  required_providers {
    aws = { source = "hashicorp/aws", version = "= 6.75.0" }
  }
}
