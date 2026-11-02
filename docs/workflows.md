# SkillPassport test journey specifications (not executable yet)

## Assessment E2E
Candidate uploads assessment attachment -> requests review -> non-charging payment simulation (MUST confirm sandbox/test mode) -> super admin initial approval -> designated reviewer submits review -> super admin final approval -> published to the same candidate.

## Media E2E
Candidate uploads media -> requests review -> test-mode payment step -> super admin approval -> reviewer review -> super admin final review -> published to candidate.

## Document E2E
Candidate uploads document -> requests verification -> verifier forwards to super admin -> super admin approval -> verifier completes verification -> super admin final approval -> published to candidate.

## Job E2E
Candidate applies -> an authorized job company role shortlists -> an authorized role assigns assessment -> candidate completes assessment (sequence to verify) -> authorized role schedules interview -> candidate sees details.

## Execution requirements
* Maintain stable test IDs and IDs of submissions/applications between role switches.
* Maintain separate browser contexts per role; no session cross-contamination.
* Confirm exact status values, which role reviews which queue, rejection paths and permissible transitions.
* Confirm each job company role's actual rights; 'multiple' does not mean 'all'.
* Synthetic data only. No state-changing workflows against production by default.
* Permission tests must also verify server refusal; hiding a button is not sufficient.
