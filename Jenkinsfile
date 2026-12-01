// Runs the same two Nosotros suites as .github/workflows/nosotros-daily.yml.
// Needs a Jenkins "Secret file" credential with ID nosotros-env containing the SITE_* logins.
pipeline {
    agent {
        docker {
            // Must match the Playwright version in package-lock.json
            image 'mcr.microsoft.com/playwright:v1.64.1-noble'
            args '--init --ipc=host'
        }
    }
    options {
        timeout(time: 80, unit: 'MINUTES')
        // Both suites share test accounts, so never run two builds at once
        disableConcurrentBuilds()
    }
    environment {
        CI = 'true'
        HOME = '/tmp' // gives npm a writable home inside the container
        SITE_URL = 'https://dev.nosotrosonline.com'
    }
    stages {
        stage('Install') {
            steps {
                sh 'rm -rf .env ci-reports playwright-report artifacts test-results'
                sh 'npm ci'
            }
        }
        stage('Load logins') {
            steps {
                withCredentials([file(credentialsId: 'nosotros-env', variable: 'ENV_FILE')]) {
                    sh 'install -m 600 "$ENV_FILE" .env'
                }
            }
        }
        // A failure here fails the build, but the security suite still runs
        stage('Functional') {
            steps {
                catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
                    sh 'npm run test:ci:functional:nosotros'
                }
            }
            post {
                always {
                    // Keep these reports before the next suite overwrites them
                    sh '''
                        mkdir -p ci-reports/functional
                        for p in playwright-report artifacts test-results; do
                            if [ -e "$p" ]; then mv "$p" ci-reports/functional/; fi
                        done
                    '''
                }
            }
        }
        // Stays red while known findings are unfixed, so it does not fail the build
        stage('Security') {
            steps {
                catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {
                    sh 'npm run test:ci:security:nosotros'
                }
            }
            post {
                always {
                    sh '''
                        mkdir -p ci-reports/security
                        for p in playwright-report artifacts test-results; do
                            if [ -e "$p" ]; then mv "$p" ci-reports/security/; fi
                        done
                    '''
                }
            }
        }
    }
    post {
        always {
            archiveArtifacts allowEmptyArchive: true, artifacts: 'ci-reports/*/playwright-report/**, ci-reports/*/artifacts/reports/**, ci-reports/*/artifacts/test-results.json, ci-reports/*/artifacts/nosotros/**/BUGS.md'
            // Recipients are set in Jenkins (Default Recipients), so no addresses are stored here
            emailext(
                to: '$DEFAULT_RECIPIENTS',
                subject: "${env.JOB_NAME} #${env.BUILD_NUMBER}: ${currentBuild.currentResult}",
                body: """Result: ${currentBuild.currentResult}
Build: ${env.BUILD_URL}
SUCCESS can still include security failures. Check the Security stage."""
            )
        }
        cleanup {
            sh 'rm -f .env'
        }
    }
}
