pipeline {
    agent {
        docker {
            // The version here must match @playwright/test in your package.json
            image 'mcr.microsoft.com/playwright:v1.64.1-noble'
            args '--init --ipc=host'
        }
    }
    options {
        timeout(time: 30, unit: 'MINUTES')
        disableConcurrentBuilds()
    }
    environment {
        CI = 'true'
        HOME = '/tmp' // gives npm a writable home inside the container
        PLAYWRIGHT_JUNIT_OUTPUT_NAME = 'results/junit.xml'
        // If your agent calls an LLM: add a "Secret text" credential with ID llm-api-key,
        // rename the variable to what your code reads, and uncomment.
        // LLM_API_KEY = credentials('llm-api-key')
    }
    stages {
        stage('Install') {
            steps {
                sh 'npm ci'
            }
        }
        stage('Run') {
            steps {
                // For a standalone script, replace with e.g. sh 'node agent.js'
                sh 'npx playwright test --reporter=line,html,junit'
            }
        }
    }
    post {
        always {
            junit testResults: 'results/junit.xml', allowEmptyResults: true
            archiveArtifacts artifacts: 'playwright-report/**, test-results/**', allowEmptyArchive: true
        }
    }
}
